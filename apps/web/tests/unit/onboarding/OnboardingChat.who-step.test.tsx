import { TooltipProvider } from '@jovie/ui/atoms/tooltip';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { UIMessage } from 'ai';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OnboardingChat } from '@/components/features/onboarding/OnboardingChat';

const chat = vi.hoisted(() => ({
  messages: [] as UIMessage[],
  onError: undefined as undefined | ((error: Error) => void),
  sendMessage: vi.fn(),
  setMessages: vi.fn(),
}));

vi.mock('@ai-sdk/react', () => ({
  useChat: (options: {
    messages: UIMessage[];
    onError?: (error: Error) => void;
  }) => {
    chat.onError = options.onError;
    return {
      messages: chat.messages,
      sendMessage: chat.sendMessage,
      setMessages: chat.setMessages,
      status: 'ready',
      stop: vi.fn(),
    };
  },
}));

vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));
vi.mock('@/lib/flags/client', () => ({ useAppFlag: () => false }));

const ARTIST = {
  id: '4Z8W4fKeB5YxbusRsdQVPb',
  name: 'Ivo Lindqvist',
  url: 'https://open.spotify.com/artist/4Z8W4fKeB5YxbusRsdQVPb',
  followers: 12_400,
  popularity: 40,
};

vi.mock('@/lib/queries/useArtistSearchQuery', () => ({
  useArtistSearchQuery: () => ({
    results: [ARTIST],
    state: 'success',
    error: null,
    search: vi.fn(),
    searchImmediate: vi.fn(),
    clear: vi.fn(),
    query: 'Ivo Lindqvist',
    isPending: false,
  }),
}));

function renderChat(ui: ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>{ui}</TooltipProvider>
    </QueryClientProvider>
  );
}

async function pickFirstMatch() {
  const user = userEvent.setup();
  const input = await screen.findByRole('combobox', { name: 'Who are you?' });
  await user.clear(input);
  await user.type(input, 'Ivo Lindqvist');
  await user.keyboard('{Enter}');
}

describe('OnboardingChat step 1 (JOV-17962)', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.stubEnv('NODE_ENV', 'test');
    chat.messages = [];
    chat.onError = undefined;
    chat.sendMessage.mockReset();
    chat.setMessages.mockReset();
  });

  it('opens a blank /start visit on step 1 and mounts zero conversation renderers (JOV-12023, JOV-17962)', () => {
    renderChat(
      <OnboardingChat turnstileToken='token' turnstileStatus='verified' />
    );
    expect(screen.getByTestId('onboarding-who-step')).toBeTruthy();
    expect(screen.queryByTestId('chat-empty-state-composer-region')).toBeNull();
    expect(screen.queryByTestId('chat-input')).toBeNull();
    expect(screen.queryByTestId('onboarding-sign-in-skip')).toBeNull();
    expect(screen.queryByTestId('onboarding-starter-suggestions')).toBeNull();
    expect(screen.queryByTestId(/profile-rail|chat-message/)).toBeNull();
  });

  it('falls back to step 1 when a stored intent is missing', async () => {
    renderChat(
      <OnboardingChat
        intentId='missing-intent'
        turnstileToken='token'
        turnstileStatus='verified'
      />
    );

    await vi.waitFor(() => {
      expect(screen.getByTestId('onboarding-who-step')).toBeTruthy();
    });
    expect(screen.queryByTestId('onboarding-starter-suggestions')).toBeNull();
  });

  it('sends the pick with the Spotify id once verified', async () => {
    renderChat(
      <OnboardingChat turnstileToken='token' turnstileStatus='verified' />
    );
    await pickFirstMatch();
    expect(chat.sendMessage).toHaveBeenCalledExactlyOnceWith({
      text: expect.stringContaining('Ivo Lindqvist'),
      metadata: { spotifyArtistId: ARTIST.id },
    });
  });

  it('holds a pick made before the security check, then sends it with its id', async () => {
    const onTurnstileRequired = vi.fn();
    const view = renderChat(
      <OnboardingChat
        turnstileToken={null}
        turnstileStatus='interactive'
        turnstilePanel={<div data-testid='test-turnstile-panel' />}
        onTurnstileRequired={onTurnstileRequired}
      />
    );
    await pickFirstMatch();

    expect(chat.sendMessage).not.toHaveBeenCalled();
    expect(onTurnstileRequired).toHaveBeenCalledWith(
      'One quick check before we send'
    );
    // The visitor stays on step 1 while the check runs.
    expect(screen.getByTestId('onboarding-who-step')).toBeVisible();
    expect(screen.getByTestId('test-turnstile-panel')).toBeInTheDocument();

    view.rerender(
      <QueryClientProvider client={new QueryClient()}>
        <TooltipProvider>
          <OnboardingChat
            turnstileToken='fresh-token'
            turnstileStatus='verified'
            onTurnstileRequired={onTurnstileRequired}
          />
        </TooltipProvider>
      </QueryClientProvider>
    );

    await vi.waitFor(() =>
      expect(chat.sendMessage).toHaveBeenCalledExactlyOnceWith({
        text: expect.stringContaining('Ivo Lindqvist'),
        metadata: { spotifyArtistId: ARTIST.id },
      })
    );
  });

  it('returns to step 1 after a failed pick and retries with the same id', async () => {
    const user = userEvent.setup();
    renderChat(
      <OnboardingChat turnstileToken='token' turnstileStatus='verified' />
    );
    await pickFirstMatch();
    expect(chat.sendMessage).toHaveBeenCalledTimes(1);

    act(() => chat.onError?.(new TypeError('Failed to fetch')));

    expect(await screen.findByTestId('onboarding-who-step')).toBeVisible();
    expect(screen.queryByRole('textbox')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Retry message' }));
    expect(chat.sendMessage).toHaveBeenCalledTimes(2);
    expect(chat.sendMessage).toHaveBeenLastCalledWith({
      text: expect.stringContaining('Ivo Lindqvist'),
      metadata: { spotifyArtistId: ARTIST.id },
    });
  });

  it('starts from scratch with the same skip event the picker sent', async () => {
    const user = userEvent.setup();
    renderChat(
      <OnboardingChat turnstileToken='token' turnstileStatus='verified' />
    );
    await user.click(
      await screen.findByRole('button', {
        name: 'Not listed? Start from scratch',
      })
    );
    expect(chat.sendMessage).toHaveBeenCalledExactlyOnceWith({
      text: 'Continue Without Spotify',
      metadata: { onboardingEvent: 'artist_none_of_these' },
    });
  });
});

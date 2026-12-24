import { TooltipProvider } from '@jovie/ui/atoms/tooltip';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { UIMessage } from 'ai';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OnboardingChat } from '@/components/features/onboarding/OnboardingChat';

const chat = vi.hoisted(() => ({
  messages: [] as UIMessage[],
  status: 'ready',
  sendMessage: vi.fn(),
  setMessages: vi.fn(),
  onError: undefined as undefined | ((error: Error) => void),
}));

vi.mock('@ai-sdk/react', () => ({
  useChat: ({ onError }: { onError: (error: Error) => void }) => {
    chat.onError = onError;
    return {
      messages: chat.messages,
      sendMessage: chat.sendMessage,
      setMessages: chat.setMessages,
      status: chat.status,
      stop: vi.fn(),
    };
  },
}));
vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));
vi.mock('@/lib/flags/client', () => ({ useAppFlag: () => false }));
vi.mock('@tanstack/react-pacer', async importOriginal => ({
  ...(await importOriginal<object>()),
  useDebouncedValue: (value: unknown) => [value],
}));
vi.mock('@/lib/queries/useHandleAvailabilityQuery', () => ({
  useHandleAvailabilityQuery: () => ({
    data: { available: true },
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
}));
vi.mock('@/lib/queries/useArtistSearchQuery', () => ({
  useArtistSearchQuery: () => ({
    results: [],
    state: 'idle',
    error: null,
    search: vi.fn(),
    searchImmediate: vi.fn(),
    clear: vi.fn(),
    query: '',
    isPending: false,
  }),
}));

const IVO = {
  id: '4Z8W4fKeB5YxbusRsdQVPb',
  name: 'Ivo Lindqvist',
  url: 'https://open.spotify.com/artist/4Z8W4fKeB5YxbusRsdQVPb',
};
const tool = (toolName: string, output: Record<string, unknown>) => ({
  type: 'dynamic-tool' as const,
  toolName,
  toolCallId: `${toolName}-${String(output.action)}`,
  state: 'output-available' as const,
  input: {},
  output,
});
const user = (
  id: string,
  text: string,
  metadata: Record<string, unknown>
): UIMessage => ({
  id,
  role: 'user',
  parts: [{ type: 'text', text }],
  metadata,
});
const reply = (id: string, ...parts: UIMessage['parts']): UIMessage => ({
  id,
  role: 'assistant',
  parts,
});
const handleCard = (handle: string) =>
  tool('checkHandle', { action: 'check_handle', handle });

const PICK = user('pick', "I'm Ivo Lindqvist", { spotifyArtistId: IVO.id });
const PICKED = reply(
  'picked',
  tool('confirmSpotifyArtist', {
    action: 'spotify_artist_confirmed',
    spotifyArtistId: IVO.id,
    artist: { ...IVO, imageUrl: null, genres: [] },
  }),
  handleCard('ivolindqvist')
);
const SKIP = user('skip', 'Continue Without Spotify', {
  onboardingEvent: 'artist_none_of_these',
});
const SKIPPED = reply(
  'skipped',
  tool('searchSpotifyArtist', { action: 'spotify_skipped', query: null }),
  handleCard('artist4821')
);
const CONFIRM = user('confirm', 'Confirmed handle @ivo', {
  onboardingEvent: 'handle_confirmed',
  handle: 'ivo',
});

const onBackChange = vi.fn();
const ui = () => (
  <QueryClientProvider client={new QueryClient()}>
    <TooltipProvider>
      <OnboardingChat
        turnstileToken='token'
        turnstileStatus='verified'
        onBackChange={onBackChange}
      />
    </TooltipProvider>
  </QueryClientProvider>
);
const step = () => screen.queryByTestId('onboarding-address-step');
const address = () => screen.getByRole('textbox', { name: 'Your Address' });
const goBack = () =>
  act(() => (onBackChange.mock.lastCall?.[0] as () => void)());
const acceptMusic = () =>
  userEvent.click(screen.getByRole('button', { name: 'That’s Me' }));

describe('OnboardingChat step 3 (JOV-17962)', () => {
  beforeEach(() => {
    chat.messages = [];
    chat.status = 'ready';
    chat.sendMessage.mockReset();
    chat.setMessages.mockReset();
    onBackChange.mockReset();
  });

  it('follows That’s Me and sends the address the visitor typed', async () => {
    chat.messages = [PICK, PICKED];
    render(ui());
    expect(step()).toBeNull();
    await acceptMusic();
    expect(address()).toHaveValue('ivolindqvist');
    expect(screen.queryByRole('textbox', { name: /chat message/i })).toBeNull();

    await userEvent.clear(address());
    await userEvent.type(address(), 'ivo{Enter}');
    expect(chat.sendMessage).toHaveBeenCalledExactlyOnceWith({
      text: 'Confirmed handle @ivo',
      metadata: { onboardingEvent: 'handle_confirmed', handle: 'ivo' },
    });
  });

  it('stays while the address saves, then hands over to sign-up', async () => {
    chat.messages = [PICK, PICKED, CONFIRM];
    chat.status = 'submitted';
    const view = render(ui());
    expect(step()).toHaveAttribute('data-address-state', 'saving');
    expect(address()).toHaveValue('ivo');

    chat.messages = [
      ...chat.messages,
      reply(
        'done',
        tool('checkHandle', { action: 'handle_confirmed', handle: 'ivo' })
      ),
    ];
    chat.status = 'ready';
    view.rerender(ui());
    expect(step()).toBeNull();
    expect(await screen.findByText('Handle confirmed')).toBeInTheDocument();
    expect(screen.getByText('@ivo')).toBeInTheDocument();
  });

  it('goes Back to step 2 and keeps the typed address', async () => {
    chat.messages = [PICK, PICKED];
    render(ui());
    await acceptMusic();
    await userEvent.clear(address());
    await userEvent.type(address(), 'ivo');
    goBack();
    expect(screen.getByTestId('onboarding-music-step')).toBeInTheDocument();
    await acceptMusic();
    expect(address()).toHaveValue('ivo');
    expect(chat.sendMessage).not.toHaveBeenCalled();
  });

  it('opens at once after Start from scratch, and Back returns to step 1', async () => {
    chat.messages = [SKIP];
    chat.status = 'submitted';
    const view = render(ui());
    expect(step()).toHaveAttribute('data-address-state', 'loading');

    chat.messages = [SKIP, SKIPPED];
    chat.status = 'ready';
    view.rerender(ui());
    expect(address()).toHaveValue('artist4821');

    goBack();
    expect(
      screen.getByRole('combobox', { name: 'Who are you?' })
    ).toBeInTheDocument();
    expect(onBackChange).toHaveBeenLastCalledWith(null);
    // The same way out again has nothing new to tell the server.
    await userEvent.click(screen.getByTestId('onboarding-who-scratch'));
    expect(address()).toHaveValue('artist4821');
    expect(chat.sendMessage).not.toHaveBeenCalled();
  });

  it('takes an artist picked after going Back from scratch, and Not me still works', async () => {
    chat.messages = [SKIP, SKIPPED];
    const view = render(ui());
    goBack();
    const who = screen.getByRole('combobox', { name: 'Who are you?' });
    await userEvent.type(who, IVO.url);
    await userEvent.click(screen.getByTestId('onboarding-who-use-link'));
    expect(chat.sendMessage).toHaveBeenCalledExactlyOnceWith({ text: IVO.url });

    chat.messages = [SKIP, SKIPPED, PICK, PICKED];
    view.rerender(ui());
    await userEvent.click(screen.getByRole('button', { name: 'Not me' }));
    expect(
      screen.getByRole('combobox', { name: 'Who are you?' })
    ).toBeInTheDocument();
    expect(step()).toBeNull();
  });

  it('keeps the page and its retry when the address could not be saved', async () => {
    chat.messages = [SKIP, SKIPPED];
    render(ui());
    await userEvent.type(address(), '{Enter}');
    act(() => chat.onError?.(new Error('Failed to fetch')));
    expect(step()).not.toBeNull();
    expect(screen.getByTestId('onboarding-message-recovery')).toBeVisible();

    // A new address replaces the failed one, so the old retry goes away.
    await userEvent.type(address(), 'x');
    expect(screen.queryByTestId('onboarding-message-recovery')).toBeNull();
    expect(step()).not.toBeNull();
  });

  it('never repeats step 3 for a visitor who already moved on', () => {
    chat.messages = [PICK, PICKED, CONFIRM];
    render(ui());
    expect(step()).toBeNull();
  });
});

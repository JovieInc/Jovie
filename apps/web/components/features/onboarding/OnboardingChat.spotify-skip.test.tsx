import { TooltipProvider } from '@jovie/ui/atoms/tooltip';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { UIMessage } from 'ai';
import { expect, it, vi } from 'vitest';
import { OnboardingChat } from './OnboardingChat';

const { sendMessage, search } = vi.hoisted(() => ({
  sendMessage: vi.fn(),
  search: { query: '' },
}));

vi.mock('next/dynamic', async () => {
  const { default: dynamic } = await import('next/dist/shared/lib/app-dynamic');
  return { default: dynamic };
});

vi.mock('./onboardingConversationChunks', async importOriginal => ({
  ...(await importOriginal<typeof import('./onboardingConversationChunks')>()),
  OnboardingSpotifyArtistPickerCard: (
    await import('./OnboardingSpotifyArtistPickerCard')
  ).OnboardingSpotifyArtistPickerCard,
}));

vi.mock('@ai-sdk/react', () => ({
  useChat: ({ messages }: { messages: UIMessage[] }) => ({
    messages,
    sendMessage,
    setMessages: vi.fn(),
    status: 'ready',
    stop: vi.fn(),
  }),
}));

vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));
vi.mock('@/lib/flags/client', () => ({ useAppFlag: () => false }));

vi.mock('@/lib/queries/useArtistSearchQuery', () => ({
  useArtistSearchQuery: () => ({
    results: search.query
      ? [
          {
            id: 'fixture-artist',
            name: search.query,
            url: 'https://open.spotify.com/artist/fixture-artist',
            followers: 12_300,
            popularity: 48,
          },
        ]
      : [],
    state: 'idle',
    error: null,
    search: vi.fn(),
    searchImmediate: vi.fn(),
    clear: vi.fn(),
    query: search.query,
    isPending: false,
  }),
}));

function renderPicker(initialQuery: string | null) {
  search.query = initialQuery ?? '';
  sendMessage.mockClear();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <OnboardingChat
          turnstileToken='turnstile-token'
          turnstileStatus='verified'
          initialMessages={[
            {
              id: 'user-artist',
              role: 'user',
              parts: [{ type: 'text', text: 'I want to claim my profile' }],
            },
            {
              id: 'assistant-picker',
              role: 'assistant',
              parts: [
                {
                  type: 'tool-searchSpotifyArtist',
                  toolCallId: 'artist-picker',
                  state: 'output-available',
                  input: {},
                  output: { action: 'open_artist_picker', query: initialQuery },
                },
              ],
            },
          ]}
        />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

it('submits the empty artist picker choice without claiming artists were shown', async () => {
  const user = userEvent.setup();
  renderPicker(null);

  await user.click(
    await screen.findByRole('button', { name: 'Continue Without Spotify' })
  );

  expect(sendMessage).toHaveBeenCalledExactlyOnceWith({
    text: 'Continue Without Spotify',
    metadata: { onboardingEvent: 'artist_none_of_these' },
  });
});

it('keeps the original transcript text when rejecting shown candidates', async () => {
  const user = userEvent.setup();
  renderPicker('Test Artist');

  await user.click(await screen.findByRole('button', { name: 'Not Me' }));
  await user.click(
    await screen.findByRole('button', { name: 'None of These' })
  );

  expect(sendMessage).toHaveBeenCalledExactlyOnceWith({
    text: 'None of these artists match',
    metadata: { onboardingEvent: 'artist_none_of_these' },
  });
});

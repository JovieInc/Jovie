import { TooltipProvider } from '@jovie/ui/atoms/tooltip';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { UIMessage } from 'ai';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OnboardingChat } from '@/components/features/onboarding/OnboardingChat';
import {
  ACCOUNT_ARTIST_CONFLICT_LINE,
  OWNERSHIP_CONFLICT_LINE,
} from '@/lib/chat/onboarding-script/script';

const chat = vi.hoisted(() => ({
  messages: [] as UIMessage[],
  status: 'ready',
  sendMessage: vi.fn(),
}));

vi.mock('@ai-sdk/react', () => ({
  useChat: () => ({
    messages: chat.messages,
    sendMessage: chat.sendMessage,
    setMessages: vi.fn(),
    status: chat.status,
    stop: vi.fn(),
  }),
}));
vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));
vi.mock('@/lib/flags/client', () => ({ useAppFlag: () => false }));

const artist = (id: string, name: string) => ({
  id,
  name,
  url: `https://open.spotify.com/artist/${id}`,
  followers: 10,
  popularity: 1,
});
const IVO = artist('4Z8W4fKeB5YxbusRsdQVPb', 'Ivo Lindqvist');
const MIRA = artist('1vCWHaC5f2uS3yhpwWbIA6', 'Mira Sand');
const search = vi.hoisted(() => ({ results: [] as unknown[], query: '' }));

vi.mock('@/lib/queries/useArtistSearchQuery', () => ({
  useArtistSearchQuery: () => ({
    results: search.results,
    state: 'success',
    error: null,
    search: vi.fn(),
    searchImmediate: vi.fn(),
    clear: vi.fn(),
    query: search.query,
    isPending: false,
  }),
}));

const picked = (who: typeof IVO): UIMessage => ({
  id: `pick-${who.id}`,
  role: 'user',
  parts: [{ type: 'text', text: `I'm ${who.name}` }],
  metadata: { spotifyArtistId: who.id },
});
const confirmed = (who: typeof IVO, text = 'Keep the handle below.') =>
  ({
    id: `confirm-${who.id}`,
    role: 'assistant',
    parts: [
      {
        type: 'tool-confirmSpotifyArtist',
        toolCallId: `c-${who.id}`,
        state: 'output-available',
        input: {},
        output: {
          action: 'spotify_artist_confirmed',
          spotifyArtistId: who.id,
          artist: { ...who, imageUrl: null, genres: [] },
          catalog: {
            total: 3,
            firstReleaseYear: 2024,
            releases: [
              {
                id: 'r1',
                title: `${who.name} One`,
                releaseType: 'single',
                releaseDate: '2026-01-01',
                artworkUrl: 'https://i.scdn.co/image/r1',
                spotifyUrl: 'https://open.spotify.com/album/r1',
              },
            ],
          },
        },
      },
      { type: 'text', text },
    ],
  }) as UIMessage;

const onBackChange = vi.fn();
const ui = (signInHref: string | null = '/signin') => (
  <QueryClientProvider client={new QueryClient()}>
    <TooltipProvider>
      <OnboardingChat
        turnstileToken='token'
        turnstileStatus='verified'
        signInHref={signInHref}
        onBackChange={onBackChange}
      />
    </TooltipProvider>
  </QueryClientProvider>
);
const isMusicStep = () => screen.queryByTestId('onboarding-music-step');
const whoInput = () => screen.queryByRole('combobox', { name: 'Who are you?' });

async function pickFromStepOne(who: typeof IVO) {
  search.results = [who];
  search.query = who.name;
  const input = whoInput();
  if (!input) throw new Error('step 1 is not open');
  await userEvent.clear(input);
  await userEvent.type(input, `${who.name}{Enter}`);
}

describe('OnboardingChat step 2 (JOV-17962)', () => {
  beforeEach(() => {
    chat.messages = [];
    chat.status = 'ready';
    chat.sendMessage.mockReset();
    onBackChange.mockReset();
  });

  it('opens on the pick, never the chat, and shows covers once confirmed', async () => {
    const view = render(ui());
    await pickFromStepOne(IVO);
    chat.messages = [picked(IVO)];
    chat.status = 'submitted';
    view.rerender(ui());
    expect(isMusicStep()).toHaveAttribute('data-music-state', 'loading');
    expect(screen.queryByTestId('chat-user-bubble')).toBeNull();

    chat.messages = [picked(IVO), confirmed(IVO)];
    chat.status = 'ready';
    view.rerender(ui());
    expect(isMusicStep()).toHaveAttribute('data-catalog-releases', '1');
    expect(screen.getByRole('status')).toHaveTextContent(
      'Ivo Lindqvist, 3 releases since 2024'
    );
  });

  it('waits on step 2 while a pasted link is read', () => {
    chat.messages = [
      {
        id: 'link',
        role: 'user',
        parts: [{ type: 'text', text: IVO.url }],
      },
    ];
    chat.status = 'submitted';
    render(ui());
    expect(isMusicStep()).toHaveAttribute('data-music-state', 'loading');
  });

  it('continues after That’s Me without sending anything', async () => {
    chat.messages = [picked(IVO), confirmed(IVO)];
    render(ui());
    await userEvent.click(screen.getByRole('button', { name: 'That’s Me' }));
    expect(isMusicStep()).toBeNull();
    expect(whoInput()).toBeNull();
    expect(
      screen.getByRole('region', { name: 'Jovie Onboarding Chat' })
    ).toBeInTheDocument();
    expect(chat.sendMessage).not.toHaveBeenCalled();
  });

  it('returns to a blank step 1 on Not me, and accepts a different artist', async () => {
    chat.messages = [picked(IVO), confirmed(IVO)];
    const view = render(ui());
    await userEvent.click(screen.getByRole('button', { name: 'Not me' }));
    expect(whoInput()).toHaveValue('');

    await pickFromStepOne(MIRA);
    expect(chat.sendMessage).toHaveBeenCalledExactlyOnceWith({
      text: expect.stringContaining('Mira Sand'),
      metadata: { spotifyArtistId: MIRA.id },
    });
    chat.messages = [...chat.messages, picked(MIRA)];
    chat.status = 'submitted';
    view.rerender(ui());
    expect(screen.getByRole('status')).toHaveTextContent('Mira Sand');
    expect(screen.queryByText('Ivo Lindqvist')).toBeNull();

    chat.messages = [...chat.messages, confirmed(MIRA)];
    chat.status = 'ready';
    view.rerender(ui());
    await userEvent.click(screen.getByRole('button', { name: 'That’s Me' }));
    expect(isMusicStep()).toBeNull();
    expect(whoInput()).toBeNull();
    // Nothing about the rejected artist is left to act on.
    expect(await screen.findByText(/Mira Sand/)).toBeInTheDocument();
    expect(screen.queryByText(/Ivo Lindqvist/)).toBeNull();
  });

  it('goes Back with the name kept, and the same artist reopens step 2 unsent', async () => {
    chat.messages = [picked(IVO), confirmed(IVO)];
    render(ui());
    const back = onBackChange.mock.lastCall?.[0] as () => void;
    act(() => back());
    expect(whoInput()).toHaveValue('Ivo Lindqvist');
    expect(onBackChange).toHaveBeenLastCalledWith(null);

    await pickFromStepOne(IVO);
    expect(isMusicStep()).not.toBeNull();
    expect(chat.sendMessage).not.toHaveBeenCalled();
  });

  it('starts from scratch after Not me', async () => {
    chat.messages = [picked(IVO), confirmed(IVO)];
    render(ui());
    await userEvent.click(screen.getByRole('button', { name: 'Not me' }));
    await userEvent.click(screen.getByTestId('onboarding-who-scratch'));
    expect(chat.sendMessage).toHaveBeenCalledExactlyOnceWith({
      text: 'Continue Without Spotify',
      metadata: { onboardingEvent: 'artist_none_of_these' },
    });
  });

  it.each([OWNERSHIP_CONFLICT_LINE.text, ACCOUNT_ARTIST_CONFLICT_LINE.text])(
    'offers account access without exposing the server conflict: %s',
    words => {
      chat.messages = [picked(IVO), confirmed(IVO, words)];
      const view = render(ui());
      expect(screen.getByRole('status').textContent).toBe(
        `${IVO.name} is already on Jovie`
      );
      expect(screen.queryByText(words)).toBeNull();
      expect(screen.getByRole('link', { name: 'Sign In' })).toHaveAttribute(
        'href',
        '/signin'
      );
      expect(screen.getByRole('button', { name: 'Not me' })).toBeEnabled();
      expect(screen.queryByRole('button', { name: 'That’s Me' })).toBeNull();

      view.rerender(ui(null));
      expect(screen.queryByRole('link', { name: 'Sign In' })).toBeNull();
      expect(
        screen.getByRole('button', { name: 'Switch Account' })
      ).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Not me' })).toBeEnabled();
      expect(screen.queryByRole('button', { name: 'That’s Me' })).toBeNull();
    }
  );

  it('never repeats step 2 for a visitor who already moved on', () => {
    chat.messages = [
      picked(IVO),
      confirmed(IVO),
      {
        id: 'handle',
        role: 'user',
        parts: [{ type: 'text', text: 'Confirmed handle @ivo' }],
        metadata: { onboardingEvent: 'handle_confirmed', handle: 'ivo' },
      },
    ];
    render(ui());
    expect(isMusicStep()).toBeNull();
  });
});

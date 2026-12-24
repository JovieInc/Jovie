import type { UIMessage } from 'ai';
import { describe, expect, it, vi } from 'vitest';
import { createOnboardingTurnState } from './onboarding-tool-impls';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/spotify', () => ({ getSpotifyArtist: vi.fn() }));

const toolTurn = (id: string, name: string, output: object) =>
  ({
    id,
    role: 'assistant',
    parts: [
      {
        type: `tool-${name}`,
        toolCallId: id,
        state: 'output-available',
        input: {},
        output,
      },
    ],
  }) as unknown as UIMessage;

const confirmed = toolTurn('confirm', 'confirmSpotifyArtist', {
  action: 'spotify_artist_confirmed',
  spotifyArtistId: '1Cs0zKBU1kc0i8ypK3B9ai',
  artist: { id: '1Cs0zKBU1kc0i8ypK3B9ai', name: 'David Guetta', genres: [] },
});
const skipped = toolTurn('skip', 'searchSpotifyArtist', {
  action: 'spotify_skipped',
  query: null,
});
const restore = (messages: UIMessage[]) =>
  createOnboardingTurnState({ sessionId: 's', turnCount: 3, messages });

describe('a turned-down artist (JOV-17962)', () => {
  it('is restored only until the visitor starts from scratch', () => {
    expect(restore([confirmed])).toMatchObject({
      spotifyArtistId: '1Cs0zKBU1kc0i8ypK3B9ai',
      spotifyArtistName: 'David Guetta',
    });
    expect(restore([confirmed, skipped])).toMatchObject({
      spotifyArtistId: null,
      spotifyArtistName: null,
      catalogPreview: null,
    });
  });
});

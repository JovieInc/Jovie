import { describe, expect, it } from 'vitest';
import type { PersistedToolEvent } from '@/lib/chat/tool-events';
import {
  deriveClaimedOnboardingStateFromMessageRows,
  deriveClaimedOnboardingStateFromToolEvents,
} from './claimed-state';

it('recovers a scratch display name without claiming a provider identity', () => {
  const state = deriveClaimedOnboardingStateFromToolEvents([
    event('searchSpotifyArtist', {
      action: 'spotify_skipped',
      scratchName: 'Nora Vale',
    }),
    event('checkHandle', {
      action: 'handle_confirmed',
      handle: 'anotheraddress',
    }),
  ]);
  expect(state).toMatchObject({
    scratchName: 'Nora Vale',
    artist: null,
    handle: 'anotheraddress',
  });
});

function event(
  toolName: string,
  output: Record<string, unknown>,
  input?: Record<string, unknown>
): PersistedToolEvent {
  return {
    schemaVersion: 2,
    toolCallId: `${toolName}-${Math.random().toString(36).slice(2)}`,
    toolName,
    state: 'succeeded',
    input,
    output,
    uiHint: 'artifact',
  };
}

describe('claimed onboarding state', () => {
  it('derives selected artist, handle, social links, and interview signals from tool events', () => {
    const state = deriveClaimedOnboardingStateFromToolEvents([
      event('confirmSpotifyArtist', {
        action: 'spotify_artist_confirmed',
        spotifyArtistId: '1Cs0zKBU1kc0i8ypK3B9ai',
        artist: {
          id: '1Cs0zKBU1kc0i8ypK3B9ai',
          name: 'David Guetta',
          url: 'https://open.spotify.com/artist/1Cs0zKBU1kc0i8ypK3B9ai',
          imageUrl: 'https://i.scdn.co/image/david.jpg',
          followers: 28_000_000,
          popularity: 84,
          genres: ['edm', 'pop dance'],
        },
      }),
      event('checkHandle', {
        action: 'check_handle',
        handle: '@davidguetta',
      }),
      event('checkHandle', {
        action: 'handle_confirmed',
        handle: '@davidguettaofficial',
      }),
      event('proposeSocialLink', {
        action: 'propose_social_link',
        url: 'https://instagram.com/davidguetta',
      }),
      event(
        'recordInterviewSignal',
        { action: 'signal_recorded', signalCount: 1 },
        { audienceBand: 'over_500k', releaseStage: 'ongoing_rollout' }
      ),
    ]);

    expect(state.artist).toEqual(
      expect.objectContaining({
        id: '1Cs0zKBU1kc0i8ypK3B9ai',
        name: 'David Guetta',
        followers: 28_000_000,
        popularity: 84,
      })
    );
    expect(state.handle).toBe('davidguettaofficial');
    expect(state.socialLinks).toEqual(['https://instagram.com/davidguetta']);
    expect(state.interviewSignals).toEqual([
      { audienceBand: 'over_500k', releaseStage: 'ongoing_rollout' },
    ]);
  });

  it('never claims an artist the visitor turned down (JOV-17962)', () => {
    const confirmed = event('confirmSpotifyArtist', {
      action: 'spotify_artist_confirmed',
      spotifyArtistId: '1Cs0zKBU1kc0i8ypK3B9ai',
      artist: { id: '1Cs0zKBU1kc0i8ypK3B9ai', name: 'David Guetta' },
    });
    const skipped = event('searchSpotifyArtist', {
      action: 'spotify_skipped',
      query: null,
    });
    const claimed = (events: PersistedToolEvent[]) =>
      deriveClaimedOnboardingStateFromToolEvents(events).artist?.id ?? null;
    expect(claimed([confirmed])).toBe('1Cs0zKBU1kc0i8ypK3B9ai');
    expect(claimed([confirmed, skipped])).toBeNull();
    expect(claimed([confirmed, skipped, confirmed])).toBe(
      '1Cs0zKBU1kc0i8ypK3B9ai'
    );
  });

  it('keeps the locked handle when a later check repeats the homepage handle', () => {
    const state = deriveClaimedOnboardingStateFromMessageRows([
      {
        toolCalls: [
          event('checkHandle', { action: 'check_handle', handle: 'homepage' }),
          event('checkHandle', {
            action: 'handle_confirmed',
            handle: 'locked',
          }),
          event('checkHandle', { action: 'check_handle', handle: 'homepage' }),
        ],
      },
    ]);

    expect(state.handle).toBe('locked');
  });

  it('decodes persisted message rows and refuses invalid handles', () => {
    const rows = [
      {
        toolCalls: [
          event('checkHandle', {
            action: 'check_handle',
            handle: 'admin',
          }),
          event('recordInterviewSignal', {
            action: 'signal_recorded',
            signal: { currentTool: { name: 'Linktree' } },
          }),
        ],
      },
    ];

    const state = deriveClaimedOnboardingStateFromMessageRows(rows);

    expect(state.handle).toBeNull();
    expect(state.interviewSignals).toEqual([
      { currentTool: { name: 'Linktree' } },
    ]);
  });

  it('does not overwrite an available handle with a subsequent unavailable check_handle', () => {
    const state = deriveClaimedOnboardingStateFromToolEvents([
      event('checkHandle', {
        action: 'check_handle',
        handle: '@luna',
        available: true,
      }),
      event('checkHandle', {
        action: 'check_handle',
        handle: '@takenname',
        available: false,
      }),
    ]);

    expect(state.handle).toBe('luna');
  });
});

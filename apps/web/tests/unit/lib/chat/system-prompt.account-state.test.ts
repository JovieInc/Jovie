import { describe, expect, it } from 'vitest';
import { buildSystemPrompt } from '@/lib/chat/system-prompt';

const baseContext = {
  displayName: 'The Artist',
  username: 'theartist',
  bio: null,
  genres: [],
  spotifyFollowers: 12345,
  spotifyPopularity: 57,
  profileViews: 0,
  hasSocialLinks: true,
  hasMusicLinks: true,
  tippingStats: {
    tipClicks: 0,
    tipsSubmitted: 0,
    totalReceivedCents: 0,
    monthReceivedCents: 0,
  },
};

describe('what the prompt says about the artist’s own accounts', () => {
  it('dates the Spotify check instead of implying everything is in sync', () => {
    const spotify = {
      ...baseContext,
      spotifyUrl: 'https://open.spotify.com/a',
    };
    const checked = buildSystemPrompt(
      { ...spotify, spotifyReleaseSyncedAt: new Date('2026-12-20T09:00:00Z') },
      []
    );
    expect(checked).toContain(
      'Connected (https://open.spotify.com/a). Last checked: 2026-12-20'
    );
    expect(checked).toContain('Never say everything is synced');

    expect(
      buildSystemPrompt({ ...spotify, spotifyReleaseSyncedAt: null }, [])
    ).toContain('Last checked: unknown');
    expect(
      buildSystemPrompt(
        { ...baseContext, spotifyFollowers: null, spotifyPopularity: null },
        []
      )
    ).not.toContain('Last checked: ');
  });

  it('tells the model who can open the page and that saving never publishes', () => {
    const pending = buildSystemPrompt(
      { ...baseContext, visibility: 'pending' },
      []
    );
    expect(pending).toContain(
      '**Who can open it:** Private until we confirm it’s you'
    );
    expect(pending).toContain('It never verifies or publishes the profile');
    expect(
      buildSystemPrompt({ ...baseContext, visibility: 'public' }, [])
    ).toContain('**Who can open it:** Public');
  });
});

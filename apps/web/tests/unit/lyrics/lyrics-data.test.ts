import { describe, expect, it, vi } from 'vitest';

const select = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ db: { select } }));

const { loadLyricsRouteTrack } = await import(
  '@/app/app/(shell)/lyrics/[trackId]/lyrics-data'
);

describe('loadLyricsRouteTrack', () => {
  it('treats a mistyped id as not found without asking the database', async () => {
    await expect(
      loadLyricsRouteTrack({
        profileId: '00000000-0000-4000-8000-000000000001',
        trackId: 'nope',
        fallbackArtist: 'Artist',
      })
    ).resolves.toBeNull();
    expect(select).not.toHaveBeenCalled();
  });
});

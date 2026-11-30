import { beforeEach, describe, expect, it, vi } from 'vitest';

const { select } = vi.hoisted(() => ({ select: vi.fn() }));
vi.mock('@/lib/db', () => ({ db: { select } }));

import { TIM_WHITE_PROFILE } from '@/lib/tim-white';
import { loadArtistSearchVisibility } from './search-visibility-source';

const profile = {
  id: '00000000-0000-4000-8000-000000000001',
  username: TIM_WHITE_PROFILE.publicProfileHandle,
  displayName: TIM_WHITE_PROFILE.name,
};
const release = { id: '00000000-0000-4000-8000-000000000002', slug: 'release' };

function profiles(rows: (typeof profile)[]) {
  select.mockReturnValueOnce({
    from: () => ({ where: () => ({ limit: async () => rows }) }),
  });
}

describe('canonical artist search evidence source', () => {
  beforeEach(() => select.mockReset());

  it('returns profile and public release identities for the matched artist', async () => {
    profiles([profile]);
    select.mockReturnValueOnce({
      from: () => ({ where: async () => [release] }),
    });
    const result = await loadArtistSearchVisibility(
      { creatorProfileId: profile.id },
      TIM_WHITE_PROFILE.publicProfileUrl
    );
    expect(result?.pages).toEqual([
      {
        id: profile.id,
        url: TIM_WHITE_PROFILE.publicProfileUrl,
        kind: 'profile',
      },
      {
        id: release.id,
        url: `${TIM_WHITE_PROFILE.publicProfileUrl}/release`,
        kind: 'release',
      },
    ]);
  });

  it('fails closed before reading releases for missing or mismatched profiles', async () => {
    profiles([]);
    expect(
      await loadArtistSearchVisibility(
        { creatorProfileId: profile.id },
        TIM_WHITE_PROFILE.publicProfileUrl
      )
    ).toBeNull();
    profiles([profile]);
    expect(
      await loadArtistSearchVisibility(
        { creatorProfileId: profile.id },
        'https://jov.ie/tim-other'
      )
    ).toBeNull();
    expect(select).toHaveBeenCalledTimes(2);
  });
});

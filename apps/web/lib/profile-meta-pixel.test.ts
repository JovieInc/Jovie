import { describe, expect, it } from 'vitest';
import { resolveProfileMetaPixelIds } from '@/lib/profile-meta-pixel';
import { TIM_WHITE_PROFILE } from '@/lib/tim-white';

const JOVIE_PIXEL_ID = 'jovie-platform-pixel';
const ARTIST_PIXEL_ID = 'artist-own-pixel';

describe('resolveProfileMetaPixelIds', () => {
  it('does not load the Jovie pixel on a non-Jovie artist handle', () => {
    expect(
      resolveProfileMetaPixelIds({
        handle: 'someartist',
        creatorMetaPixelId: null,
        joviePixelId: JOVIE_PIXEL_ID,
      })
    ).toEqual([]);
  });

  it('keeps only the artist pixel on a non-Jovie artist handle', () => {
    expect(
      resolveProfileMetaPixelIds({
        handle: 'someartist',
        creatorMetaPixelId: ARTIST_PIXEL_ID,
        joviePixelId: JOVIE_PIXEL_ID,
      })
    ).toEqual([ARTIST_PIXEL_ID]);
  });

  it('keeps the Jovie pixel on a Jovie-owned handle, case-insensitively', () => {
    expect(
      resolveProfileMetaPixelIds({
        handle: TIM_WHITE_PROFILE.publicProfileHandle.toUpperCase(),
        creatorMetaPixelId: null,
        joviePixelId: JOVIE_PIXEL_ID,
      })
    ).toEqual([JOVIE_PIXEL_ID]);
  });

  it('keeps the artist pixel next to the Jovie pixel on a Jovie-owned handle', () => {
    expect(
      resolveProfileMetaPixelIds({
        handle: TIM_WHITE_PROFILE.publicProfileHandle,
        creatorMetaPixelId: ARTIST_PIXEL_ID,
        joviePixelId: JOVIE_PIXEL_ID,
      })
    ).toEqual([ARTIST_PIXEL_ID, JOVIE_PIXEL_ID]);
  });

  it('loads nothing on a Jovie-owned handle when no pixel is configured', () => {
    expect(
      resolveProfileMetaPixelIds({
        handle: TIM_WHITE_PROFILE.publicProfileHandle,
        creatorMetaPixelId: null,
        joviePixelId: undefined,
      })
    ).toEqual([]);
  });
});

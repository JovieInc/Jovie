import { describe, expect, it } from 'vitest';
import type { PublicRelease } from '@/components/features/profile/releases/types';
import {
  DEMO_UPGRADE_PREVIEW,
  findUpcomingRelease,
  previewArtistName,
  resolveUpgradeNextStep,
  toPreviewArtistRecord,
} from './upgrade-preview';

const NOW = Date.parse('2026-12-24T12:00:00Z');

function release(slug: string, releaseDate: string | null): PublicRelease {
  return {
    id: slug,
    title: slug,
    slug,
    releaseType: 'single',
    releaseDate,
    artworkUrl: null,
    artistNames: ['Ivo Lindqvist'],
  };
}

const PREVIEW = {
  ...DEMO_UPGRADE_PREVIEW,
  artist: { ...DEMO_UPGRADE_PREVIEW.artist, username: 'ivolindqvist' },
};

describe('upgrade preview', () => {
  it('finds the soonest release dated after now', () => {
    const releases = [
      release('past', '2026-11-01'),
      release('later', '2027-03-01'),
      release('soon', '2027-01-10'),
      release('undated', null),
    ];
    expect(findUpcomingRelease(releases, NOW)?.slug).toBe('soon');
    expect(
      findUpcomingRelease([release('past', '2026-11-01')], NOW)
    ).toBeNull();
  });

  it('sends the buyer to the countdown page when a release is coming', () => {
    expect(
      resolveUpgradeNextStep(
        { ...PREVIEW, releases: [release('soon', '2027-01-10')] },
        NOW
      )
    ).toEqual({
      kind: 'countdown',
      label: 'Open Countdown Page',
      href: '/ivolindqvist/soon',
      pageHref: '/ivolindqvist',
    });
  });

  it('otherwise sends the buyer to their page, and nowhere without one', () => {
    expect(resolveUpgradeNextStep({ ...PREVIEW, releases: [] }, NOW)).toEqual({
      kind: 'page',
      label: 'Open Page',
      href: '/ivolindqvist',
      pageHref: '/ivolindqvist',
    });
    expect(resolveUpgradeNextStep(null, NOW)).toBeNull();
  });

  it('draws the real identity, falling back to the handle for a blank name', () => {
    const blank = {
      ...PREVIEW.artist,
      displayName: '  ',
      avatarUrl: null,
    };
    expect(previewArtistName(blank)).toBe('ivolindqvist');
    expect(toPreviewArtistRecord(blank)).toMatchObject({
      handle: 'ivolindqvist',
      name: 'ivolindqvist',
      image_url: undefined,
    });
  });

  it('uses the demo artist for fixtures, with a release coming', () => {
    expect(DEMO_UPGRADE_PREVIEW.artist.displayName).toBe('Ivo Lindqvist');
    expect(
      DEMO_UPGRADE_PREVIEW.releases.some(r => r.slug === 'paper-satellites')
    ).toBe(true);
  });
});

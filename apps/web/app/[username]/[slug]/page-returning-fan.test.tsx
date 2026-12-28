import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  creator: vi.fn(),
  content: vi.fn(),
  preferred: vi.fn(() => null),
  state: vi.fn(),
}));
vi.mock('@/lib/analytics/returning-fan.server', () => ({
  getReturningFanState: mocks.state,
}));
vi.mock('./_lib/data', () => ({
  getCreatorByUsername: mocks.creator,
  getContentBySlug: mocks.content,
  getReleaseTrackList: vi.fn(async () => []),
  checkPromoDownloads: vi.fn(async () => null),
}));
vi.mock('@/lib/profile/opaque-internal-profile-handle.server', () => ({
  resolveOpaqueInternalProfileUsername: vi.fn(async () => ({
    action: 'serve',
  })),
}));
vi.mock('@/lib/entity/queries', () => ({
  getArtistEntitySameAs: vi.fn(async () => []),
}));
vi.mock('@/app/r/[slug]/ReleaseLandingPage', () => ({
  ReleaseLandingPage: () => null,
}));
vi.mock('@/features/release', () => ({ VideoReleasePage: () => null }));
vi.mock('./PreferredDspRedirect', () => ({
  PreferredDspRedirect: mocks.preferred,
}));

import Page from './page';

const creator = {
  id: 'creator-1',
  username: 'ivo',
  usernameNormalized: 'ivo',
  displayName: 'Ivo Lindqvist',
  isClaimed: true,
  settings: {},
};
const content = {
  id: 'release-1',
  type: 'release',
  slug: 'half-light',
  title: 'Half Light',
  artworkUrl: null,
  releaseDate: new Date('2026-01-01'),
  revealDate: null,
  providerLinks: [
    { providerId: 'spotify', url: 'https://open.spotify.com/album/1' },
  ],
};

describe('a returning fan on a song page', () => {
  beforeEach(() => mocks.preferred.mockClear());

  it.each([
    ['counting', {}, {}, 'creator-1', true],
    ['kept', {}, {}, 'creator-1', false],
    ['ended', {}, {}, null, false],
    ['counting', { isClaimed: false }, {}, null, false],
    // Music videos have a page of their own, without Get Alerts.
    ['counting', {}, { releaseType: 'music_video' }, null, false],
  ] as const)(
    'sees Get Alerts first only where it can show (%s, %o, %o)',
    async (state, creatorPart, contentPart, alertsArtistId, countVisit) => {
      mocks.state.mockResolvedValue(state);
      mocks.creator.mockResolvedValue({ ...creator, ...creatorPart });
      mocks.content.mockResolvedValue({ ...content, ...contentPart });
      renderToStaticMarkup(
        await Page({
          params: Promise.resolve({ username: 'ivo', slug: 'half-light' }),
        })
      );
      expect(mocks.preferred).toHaveBeenLastCalledWith(
        expect.objectContaining({ alertsArtistId, countVisit }),
        undefined
      );
    }
  );
});

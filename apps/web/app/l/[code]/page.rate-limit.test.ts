import { afterEach, expect, it, vi } from 'vitest';
import JovieLinkPage from './page';

const mocks = vi.hoisted(() => ({
  limit: vi.fn(),
  recordClick: vi.fn(),
  track: vi.fn(),
}));

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '192.0.2.10' }),
}));
vi.mock('@/lib/utils/bot-detection', () => ({
  detectBot: () => ({ isBot: false, shouldBlock: false, reason: 'none' }),
}));
vi.mock('@/lib/rate-limit', async () => ({
  allowIfRateLimitBackendDegraded: (await import('@/lib/rate-limit/utils'))
    .allowIfRateLimitBackendDegraded,
  publicClickLimiter: { limit: mocks.limit },
}));
vi.mock('@/lib/smart-link-mvp/store', () => ({
  findSmartLinkPageByCode: async () => ({
    kind: 'track',
    title: 'Signal Fire',
    artistName: 'The Artist',
    artworkUrl: null,
    providers: [
      {
        key: 'spotify',
        label: 'Spotify',
        url: 'https://music.example.com/track',
      },
    ],
  }),
  recordSmartLinkArrival: mocks.recordClick,
}));
vi.mock('@/lib/smart-link-mvp/claimed-release', () => ({
  claimedReleasePath: async () => null,
}));
vi.mock('@/lib/server-analytics', () => ({ trackServerEvent: mocks.track }));
vi.mock('@/lib/smart-link-mvp/artist-credits.server', () => ({
  loadCreditProfiles: async () => new Map(),
  scheduleSmartLinkArtistCredits: vi.fn(),
}));
vi.mock('@/app/r/[slug]/ReleaseLandingPage', () => ({
  ReleaseLandingPage: () => null,
}));

afterEach(() => {
  vi.resetAllMocks();
  vi.useRealTimers();
});

it('serves the landing page without recording or tracking a rate-limited human click', async () => {
  vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z') });
  mocks.limit.mockResolvedValueOnce({
    success: false,
    limit: 60,
    remaining: 0,
    reset: new Date('2026-01-01T00:01:00Z'),
  });

  const page = await JovieLinkPage({
    params: Promise.resolve({ code: 'abcd2345' }),
  });

  expect(page.props).toMatchObject({ release: { title: 'Signal Fire' } });
  expect(mocks.limit).toHaveBeenCalledExactlyOnceWith('192.0.2.10');
  expect(mocks.recordClick).not.toHaveBeenCalled();
  expect(mocks.track).not.toHaveBeenCalled();
});

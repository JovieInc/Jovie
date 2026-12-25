import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CreatorPixel, PixelEvent } from '@/lib/db/schema/pixels';

const h = vi.hoisted(() => ({
  profiles: [] as unknown[],
  lookupFails: false,
  pixels: [] as unknown[],
  saved: vi.fn(),
  facebook: vi.fn(),
  google: vi.fn(),
  tiktok: vi.fn(),
}));

vi.mock('@/lib/db', async () => {
  const { creatorProfiles } = await import('@/lib/db/schema/profiles');
  const rows = (table: unknown) => {
    if (table !== creatorProfiles) return Promise.resolve(h.pixels);
    return h.lookupFails
      ? Promise.reject(new Error('database unavailable'))
      : Promise.resolve(h.profiles);
  };
  return {
    db: {
      select: () => ({
        from: (table: unknown) => ({
          where: () => ({ limit: () => rows(table) }),
        }),
      }),
      update: () => ({
        set: (values: unknown) => {
          h.saved(values);
          return { where: () => Promise.resolve() };
        },
      }),
    },
  };
});
vi.mock('@/lib/tracking/forwarding/young-audience-suppress', () => ({
  profileHasYoungAudienceSuppress: vi.fn().mockResolvedValue(false),
}));
vi.mock('@/lib/entitlements/creator-plan', () => ({
  getCreatorEntitlements: vi.fn().mockResolvedValue({
    entitlements: { booleans: { canAccessAdPixels: true } },
  }),
  getBatchCreatorEntitlements: vi.fn(),
}));
vi.mock('@/lib/utils/pii-encryption', () => ({
  decryptPII: (value: string) => value,
}));
vi.mock('@/lib/tracking/forwarding/facebook', () => ({
  forwardToFacebook: h.facebook,
}));
vi.mock('@/lib/tracking/forwarding/google', () => ({
  forwardToGoogle: h.google,
}));
vi.mock('@/lib/tracking/forwarding/tiktok', () => ({
  forwardToTikTok: h.tiktok,
}));
vi.mock('@/lib/env-server', () => ({
  env: {
    JOVIE_FACEBOOK_PIXEL_ID: 'jovie-pixel',
    JOVIE_FACEBOOK_ACCESS_TOKEN: 'fixture-token',
  },
}));

import { TIM_WHITE_PROFILE } from '@/lib/tim-white';
import { fireSubscribeCAPIEvent } from '@/lib/tracking/fire-subscribe-event';
import { forwardEvent } from '@/lib/tracking/forwarding';

const SENT_AT = new Date('2026-12-23T00:00:00Z');

const artistPixel = {
  profileId: 'profile-1',
  facebookPixelId: 'artist-pixel',
  facebookAccessToken: 'fixture-artist-token',
  enabled: true,
  facebookEnabled: true,
} as CreatorPixel;

function pixelEvent(overrides: Partial<PixelEvent> = {}): PixelEvent {
  return {
    id: 'event-1',
    profileId: 'profile-1',
    sessionId: 'session-1',
    acquisitionId: null,
    userId: null,
    eventType: 'page_view',
    eventData: { pageUrl: 'https://jov.ie/page' },
    consentGiven: true,
    clientIp: null,
    ipHash: 'hash',
    userAgent: null,
    forwardingStatus: {},
    retryCount: 0,
    forwardAt: SENT_AT,
    createdAt: SENT_AT,
    ...overrides,
  };
}

const paths = [
  ['page events', () => forwardEvent(pixelEvent())],
  [
    'confirmed subscriptions',
    () =>
      fireSubscribeCAPIEvent({
        creatorProfileId: 'profile-1',
        email: 'fan@example.test',
      }),
  ],
] as const;

const pixelsSentTo = () =>
  h.facebook.mock.calls.map(([, config]) => config.pixelId).sort();

describe.each(paths)("Jovie's Meta account and %s", (_name, send) => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.lookupFails = false;
    h.profiles = [{ handle: 'another-artist' }];
    h.pixels = [];
    h.facebook.mockResolvedValue({ platform: 'facebook', success: true });
  });

  it("sends nothing from another artist's page", async () => {
    await send();
    expect(h.facebook).not.toHaveBeenCalled();
  });

  it('still sends from a page Jovie owns', async () => {
    h.profiles = [{ handle: TIM_WHITE_PROFILE.publicProfileHandle }];
    await send();
    expect(pixelsSentTo()).toEqual(['jovie-pixel']);
  });

  it("keeps the artist's own forwarding on another artist's page", async () => {
    h.pixels = [artistPixel];
    await send();
    expect(pixelsSentTo()).toEqual(['artist-pixel']);
  });

  it('sends to both on a page Jovie owns with its own pixel', async () => {
    h.profiles = [{ handle: TIM_WHITE_PROFILE.publicProfileHandle }];
    h.pixels = [artistPixel];
    await send();
    expect(pixelsSentTo()).toEqual(['artist-pixel', 'jovie-pixel']);
  });

  it.each([
    ['no profile row', () => (h.profiles = [])],
    ['no handle', () => (h.profiles = [{ handle: null }])],
    ['a failed lookup', () => (h.lookupFails = true)],
  ])('sends only to the artist with %s', async (_case, arrange) => {
    arrange();
    h.pixels = [artistPixel];
    await send();
    expect(pixelsSentTo()).toEqual(['artist-pixel']);
  });
});

it("does not retry an earlier failed send to Jovie from another artist's page", async () => {
  vi.clearAllMocks();
  h.lookupFails = false;
  h.profiles = [{ handle: 'another-artist' }];
  h.pixels = [];
  await forwardEvent(
    pixelEvent({
      forwardingStatus: {
        jovie_facebook: { status: 'failed', sentAt: SENT_AT.toISOString() },
      },
      retryCount: 1,
    })
  );
  expect(h.facebook).not.toHaveBeenCalled();
});

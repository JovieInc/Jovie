import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ENTITLEMENT_REGISTRY, type PlanId } from '@/lib/entitlements/registry';

const mocks = vi.hoisted(() => ({
  getCachedAuth: vi.fn(),
  getCurrentUserEntitlements: vi.fn(),
  logDeniedVerdict: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }));
vi.mock('@/lib/auth/cached', () => ({ getCachedAuth: mocks.getCachedAuth }));
vi.mock('@/lib/entitlements/server', () => ({
  getCurrentUserEntitlements: mocks.getCurrentUserEntitlements,
}));
vi.mock('@/lib/entitlements/demand-signal', () => ({
  logDeniedVerdict: mocks.logDeniedVerdict,
}));
vi.mock('@/lib/db', () => ({ db: {} }));
vi.mock('@/lib/chat/release-writes', () => ({
  mergeOwnedArtworkMetadata: vi.fn(),
}));
vi.mock('@/lib/services/canvas/artwork-face-clearance', () => ({
  isArtworkClearedForCanvas: vi.fn(),
}));
vi.mock('@/lib/services/canvas/artwork-face-review', () => ({
  artworkFaceReviewKey: vi.fn(),
  readArtworkFaceReview: vi.fn(),
}));
vi.mock('@/lib/services/canvas/service', () => ({
  buildCanvasMetadata: vi.fn(),
  getCanvasGenerationJob: vi.fn(),
  startCanvasGeneration: vi.fn(),
  validateArtworkForCanvas: vi.fn(),
}));

const entitlementsFor = (plan: PlanId) => ({
  userId: 'user_1',
  plan,
  billingVerification: 'verified',
  ...ENTITLEMENT_REGISTRY[plan].booleans,
  ...ENTITLEMENT_REGISTRY[plan].limits,
});

function request(body = '{not json') {
  return new Request('https://jov.ie/api/canvas/generate', {
    method: 'POST',
    body,
  });
}

describe('POST /api/canvas/generate entitlement (JOV-17481)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getCachedAuth.mockResolvedValue({ userId: 'user_1' });
  });

  it('denies Free with a 402 naming Pro, even though Free has aiCanUseTools', async () => {
    expect(ENTITLEMENT_REGISTRY.free.booleans.aiCanUseTools).toBe(true);
    mocks.getCurrentUserEntitlements.mockResolvedValue(entitlementsFor('free'));
    const { POST } = await import('@/app/api/canvas/generate/route');

    const response = await POST(request());

    expect(response.status).toBe(402);
    await expect(response.json()).resolves.toMatchObject({
      error: {
        code: 'ENTITLEMENT_REQUIRED',
        gate: 'canGenerateAlbumArt',
        upgrade: { eligible: true, planId: 'pro' },
      },
    });
    expect(mocks.logDeniedVerdict).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'canGenerateAlbumArt' }),
      expect.objectContaining({ surface: 'api', userId: 'user_1' })
    );
  });

  it('lets Pro past the plan gate', async () => {
    mocks.getCurrentUserEntitlements.mockResolvedValue(entitlementsFor('pro'));
    const { POST } = await import('@/app/api/canvas/generate/route');

    const response = await POST(request());

    expect(response.status).toBe(400);
    expect(mocks.logDeniedVerdict).not.toHaveBeenCalled();
  });
});

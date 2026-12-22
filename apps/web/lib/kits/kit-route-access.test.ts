// @vitest-environment node
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  getSessionContext: vi.fn(),
  getExactProfileAccess: vi.fn(),
  isAdmin: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ db: {} }));
vi.mock('@/lib/auth/session', () => ({
  getSessionContext: h.getSessionContext,
  UnauthorizedSessionError: class extends Error {
    constructor() {
      super('Unauthorized');
    }
  },
  isUnauthorizedSessionError: (error: unknown) =>
    error instanceof Error && error.message === 'Unauthorized',
}));
vi.mock('@/lib/auth/profile-access', () => ({
  getExactProfileAccess: h.getExactProfileAccess,
}));
vi.mock('@/lib/admin/roles', () => ({ isAdmin: h.isAdmin }));

const { kitRouteAccess } = await import('./kit-route-access');
const { requireKitAccess } = await import('./kit-library.server');

const CREATOR = { userId: 'user-creator', profileId: 'profile-creator' };
const request = () => new NextRequest('http://localhost/api/kits');

describe('kit library release gate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('FEATURE_KIT_LIBRARY', 'false');
    h.getSessionContext.mockResolvedValue({
      profile: { id: CREATOR.profileId },
      user: { id: CREATOR.userId },
      clerkUserId: 'clerk-creator',
    });
    h.getExactProfileAccess.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('answers 404 to a creator while KIT_LIBRARY is off', async () => {
    h.isAdmin.mockResolvedValue(false);
    expect(await kitRouteAccess().authorize(request())).toEqual({
      ok: false,
      status: 404,
      body: { error: 'Not found' },
    });
    expect(h.isAdmin).toHaveBeenCalledWith(CREATOR.userId);
  });

  it('fails closed when the staff lookup fails', async () => {
    h.isAdmin.mockRejectedValue(new Error('db down'));
    await expect(requireKitAccess(CREATOR)).rejects.toMatchObject({
      code: 'kit_not_found',
    });
  });

  it('admits every creator once FEATURE_KIT_LIBRARY is on', async () => {
    vi.stubEnv('FEATURE_KIT_LIBRARY', 'true');
    h.isAdmin.mockResolvedValue(false);
    expect(await kitRouteAccess().authorize(request())).toMatchObject({
      ok: true,
    });
    expect(h.isAdmin).not.toHaveBeenCalled();
  });

  it('admits staff first while the flag is off', async () => {
    h.isAdmin.mockResolvedValue(true);
    expect(await kitRouteAccess().authorize(request())).toEqual({
      ok: true,
      auth: {
        profileId: CREATOR.profileId,
        userId: CREATOR.userId,
        blobOwnerId: 'clerk-creator',
      },
    });
  });

  it('checks profile access before the flag', async () => {
    h.getExactProfileAccess.mockResolvedValue({ ok: false });
    expect(await kitRouteAccess().authorize(request())).toMatchObject({
      status: 401,
    });
    expect(h.isAdmin).not.toHaveBeenCalled();
  });
});

// @vitest-environment node
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  getSessionContext: vi.fn(),
  getExactProfileAccess: vi.fn(),
  getAppFlagValue: vi.fn(),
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
vi.mock('@/lib/flags/server', () => ({ getAppFlagValue: h.getAppFlagValue }));

const { kitRouteAccess } = await import('./kit-route-access');
const { requireKitAccess } = await import('./kit-library.server');

const CREATOR = { userId: 'user-creator', profileId: 'profile-creator' };
const request = () => new NextRequest('http://localhost/api/kits');

describe('kit library release gate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.getSessionContext.mockResolvedValue({
      profile: { id: CREATOR.profileId },
      user: { id: CREATOR.userId },
      clerkUserId: 'clerk-creator',
    });
    h.getExactProfileAccess.mockResolvedValue({ ok: true });
  });

  it('answers 404 to a creator without the KIT_LIBRARY flag', async () => {
    h.getAppFlagValue.mockResolvedValue(false);
    expect(await kitRouteAccess().authorize(request())).toEqual({
      ok: false,
      status: 404,
      body: { error: 'Not found' },
    });
    expect(h.getAppFlagValue).toHaveBeenCalledWith('KIT_LIBRARY', {
      userId: CREATOR.userId,
    });
  });

  it('fails closed when the flag cannot be read', async () => {
    h.getAppFlagValue.mockRejectedValue(new Error('flags down'));
    await expect(requireKitAccess(CREATOR)).rejects.toMatchObject({
      code: 'kit_not_found',
    });
  });

  it('admits a flagged (staff) creator with exact profile access', async () => {
    h.getAppFlagValue.mockResolvedValue(true);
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
    expect(h.getAppFlagValue).not.toHaveBeenCalled();
  });
});

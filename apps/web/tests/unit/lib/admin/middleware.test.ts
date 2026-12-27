import { NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const count = vi.hoisted(() => vi.fn());

const {
  mockPrivacy,
  mockGetCachedAuth,
  mockGetFreshAuth,
  mockIsAdmin,
  mockHasRecentAdminMfa,
  mockCaptureWarning,
  mockAddBreadcrumb,
} = vi.hoisted(() => ({
  mockPrivacy: vi.fn(),
  mockGetCachedAuth: vi.fn(),
  mockGetFreshAuth: vi.fn(),
  mockIsAdmin: vi.fn(),
  mockHasRecentAdminMfa: vi.fn(),
  mockCaptureWarning: vi.fn(),
  mockAddBreadcrumb: vi.fn(),
}));

vi.mock('@/lib/ovie/privacy-lock/server', () => ({
  assertOviePrivacyUnlocked: mockPrivacy,
}));
vi.mock('@/lib/ovie/privacy-lock/access', () => ({
  privacyErrorResponse: () =>
    NextResponse.json(
      { error: 'Privacy locked', code: 'PRIVACY_UNLOCK_REQUIRED' },
      { status: 403 }
    ),
}));
vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: mockGetCachedAuth,
  getFreshAuth: mockGetFreshAuth,
  getOptionalAuth: mockGetCachedAuth,
  getCachedSessionTokenAuth: mockGetCachedAuth,
}));

vi.mock('@/lib/admin/roles', () => ({
  isAdmin: mockIsAdmin,
}));

vi.mock('@/lib/admin/mfa', () => ({
  hasRecentAdminMfaReverification: mockHasRecentAdminMfa,
}));

vi.mock('@/lib/error-tracking', () => ({
  captureWarning: mockCaptureWarning,
}));

vi.mock('@sentry/nextjs', () => ({
  addBreadcrumb: mockAddBreadcrumb,
  metrics: { count },
}));

vi.mock('@/lib/auth/mask-user-id', () => ({
  maskUserIdForLog: (id: string) => `masked:${id}`,
}));

describe('requireAdmin (Better Auth)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrivacy.mockResolvedValue(undefined);
    mockHasRecentAdminMfa.mockResolvedValue(true);
    vi.resetModules();
  });

  it('returns 401 when getCachedAuth has no userId', async () => {
    mockGetCachedAuth.mockResolvedValue({
      userId: null,
      sessionId: null,
      orgId: null,
    });

    const { requireAdmin } = await import('@/lib/admin/middleware');
    const response = await requireAdmin();

    expect(response?.status).toBe(401);
    await expect(response?.json()).resolves.toEqual({
      error: 'Unauthorized. Please sign in.',
    });
    expect(mockIsAdmin).not.toHaveBeenCalled();
    expect(mockAddBreadcrumb).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'admin',
        message: 'admin/middleware: unauth hit (no user id)',
      })
    );
  });

  it('returns 403 when authenticated but not admin', async () => {
    mockGetCachedAuth.mockResolvedValue({
      userId: 'user_regular',
      sessionId: 'sess_1',
      orgId: null,
    });
    mockIsAdmin.mockResolvedValue(false);

    const { requireAdmin } = await import('@/lib/admin/middleware');
    const response = await requireAdmin();

    expect(mockIsAdmin).toHaveBeenCalledWith('user_regular');
    expect(response?.status).toBe(403);
    await expect(response?.json()).resolves.toEqual({
      error: 'Forbidden. Admin privileges required.',
    });
    expect(mockCaptureWarning).toHaveBeenCalledWith(
      expect.stringContaining('masked:user_regular')
    );
    expect(mockHasRecentAdminMfa).not.toHaveBeenCalled();
  });

  it('returns 403 when admin lacks passkey step-up', async () => {
    const auth = {
      userId: 'user_admin',
      sessionId: 'sess_stale',
      orgId: null,
    };
    mockGetCachedAuth.mockResolvedValue(auth);
    mockIsAdmin.mockResolvedValue(true);
    mockHasRecentAdminMfa.mockResolvedValue(false);
    const { requireAdmin } = await import('@/lib/admin/middleware');
    const response = await requireAdmin();
    expect(mockCaptureWarning).not.toHaveBeenCalled();
    expect(count).toHaveBeenCalledExactlyOnceWith('admin.step_up_required', 1);
    expect(mockHasRecentAdminMfa).toHaveBeenCalledWith(auth);
    expect(response?.status).toBe(403);
    await expect(response?.json()).resolves.toEqual({
      error: 'Verify your passkey for this privileged action.',
      code: 'PASSKEY_STEP_UP_REQUIRED',
    });
    expect(mockPrivacy).not.toHaveBeenCalled();
  });

  it('returns null when authenticated admin', async () => {
    mockGetCachedAuth.mockResolvedValue({
      userId: 'user_admin',
      sessionId: 'sess_admin',
      orgId: null,
    });
    mockIsAdmin.mockResolvedValue(true);

    const { requireAdmin } = await import('@/lib/admin/middleware');
    const response = await requireAdmin();

    expect(response).toBeNull();
    expect(mockIsAdmin).toHaveBeenCalledWith('user_admin');
    expect(mockHasRecentAdminMfa).toHaveBeenCalledWith({
      userId: 'user_admin',
      sessionId: 'sess_admin',
      orgId: null,
    });
    expect(mockAddBreadcrumb).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'admin',
        message: expect.stringContaining('masked:user_admin'),
      })
    );
    expect(mockGetFreshAuth).not.toHaveBeenCalled();
  });

  it('uses a fresh session when role changes require it', async () => {
    mockGetFreshAuth.mockResolvedValue({
      userId: 'user_admin',
      sessionId: 'sess_fresh',
      orgId: null,
    });
    mockIsAdmin.mockResolvedValue(true);

    const { requireAdmin } = await import('@/lib/admin/middleware');
    const response = await requireAdmin({ session: 'fresh' });

    expect(response).toBeNull();
    expect(mockGetFreshAuth).toHaveBeenCalledTimes(1);
    expect(mockGetCachedAuth).not.toHaveBeenCalled();
    expect(mockIsAdmin).toHaveBeenCalledWith('user_admin');
  });

  it('authorizes the real admin while an effective user is active', async () => {
    mockGetFreshAuth.mockResolvedValue({
      userId: 'user_target',
      actorUserId: 'user_admin',
      sessionId: 'sess_admin',
      orgId: null,
    });
    mockIsAdmin.mockResolvedValue(true);

    const { requireAdmin } = await import('@/lib/admin/middleware');
    await expect(requireAdmin({ session: 'fresh' })).resolves.toBeNull();

    expect(mockIsAdmin).toHaveBeenCalledWith('user_admin');
    expect(mockPrivacy).toHaveBeenCalledWith({
      userId: 'user_admin',
      sessionId: 'sess_admin',
    });
  });
});

describe('checkIsAdmin (Better Auth)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
  });

  it('returns false when unauthenticated', async () => {
    mockGetCachedAuth.mockResolvedValue({
      userId: null,
      sessionId: null,
      orgId: null,
    });

    const { checkIsAdmin } = await import('@/lib/admin/middleware');
    await expect(checkIsAdmin()).resolves.toBe(false);
    expect(mockIsAdmin).not.toHaveBeenCalled();
  });

  it('returns isAdmin result for authenticated users', async () => {
    mockGetCachedAuth.mockResolvedValue({
      userId: 'user_admin',
      sessionId: 'sess_admin',
      orgId: null,
    });
    mockIsAdmin.mockResolvedValue(true);

    const { checkIsAdmin } = await import('@/lib/admin/middleware');
    await expect(checkIsAdmin()).resolves.toBe(true);
    expect(mockIsAdmin).toHaveBeenCalledWith('user_admin');
  });
});

describe('admin API private data boundary', () => {
  it('denies role-authorized access before data when privacy is locked', async () => {
    mockGetCachedAuth.mockResolvedValue({
      userId: 'user_admin',
      sessionId: 's1',
    });
    mockIsAdmin.mockResolvedValue(true);
    mockHasRecentAdminMfa.mockResolvedValue(true);
    mockPrivacy.mockRejectedValue(Error('privacy locked'));
    const { requireAdmin } = await import('@/lib/admin/middleware');
    expect((await requireAdmin())?.status).toBe(403);
    expect(mockPrivacy).toHaveBeenCalledWith({
      userId: 'user_admin',
      sessionId: 's1',
    });
  });
});

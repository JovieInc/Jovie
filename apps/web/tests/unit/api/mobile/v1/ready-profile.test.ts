import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveMobileReadyProfile } from '@/lib/mobile/ready-profile-route';
import { getMobileSessionUserId } from '@/lib/mobile/session-auth';

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getAppUser: vi.fn(),
  getProfileSession: vi.fn(),
  captureError: vi.fn(),
}));

vi.mock('@/lib/auth/better-auth', () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock('@/lib/auth/app-user', () => ({
  getAppUserByBetterAuthId: mocks.getAppUser,
}));
vi.mock('@/lib/auth/session', () => ({
  getSessionContext: mocks.getProfileSession,
  SESSION_ERRORS: { USER_NOT_FOUND: 'User not found' },
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: mocks.captureError }));

const profile = {
  id: 'profile-1',
  username: 'ready-artist',
  usernameNormalized: 'ready-artist',
  displayName: 'Ready Artist',
  isPublic: true,
  onboardingCompletedAt: new Date('2026-12-06T00:00:00Z'),
};

function request() {
  return new Request('https://jov.ie/api/mobile/v1/approvals', {
    headers: { authorization: 'Bearer test-session' },
  });
}

describe('resolveMobileReadyProfile', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getSession.mockResolvedValue({
      user: { id: 'better-auth-user-1' },
      session: { id: 'bearer-session-1' },
    });
    mocks.getAppUser.mockResolvedValue({ id: 'app-user-1' });
    mocks.getProfileSession.mockResolvedValue({
      user: { userStatus: 'active' },
      profile,
    });
  });

  it('retains the session and app-user identities from one bearer lookup', async () => {
    const input = request();

    await expect(resolveMobileReadyProfile(input)).resolves.toEqual({
      ok: true,
      context: {
        clerkUserId: 'app-user-1',
        sessionId: 'bearer-session-1',
        profile,
      },
    });
    expect(mocks.getSession).toHaveBeenCalledExactlyOnceWith({
      headers: input.headers,
    });
    expect(mocks.getAppUser).toHaveBeenCalledExactlyOnceWith(
      'better-auth-user-1'
    );
    expect(mocks.getProfileSession).toHaveBeenCalledExactlyOnceWith({
      clerkUserId: 'app-user-1',
      requireUser: true,
      requireProfile: false,
    });
  });

  it.each([null, { user: { id: 'better-auth-user-1' }, session: { id: '' } }])(
    'stops without a valid Better Auth session',
    async session => {
      mocks.getSession.mockResolvedValue(session);
      const result = await resolveMobileReadyProfile(request());

      expect(result).toMatchObject({ ok: false, response: { status: 401 } });
      expect(mocks.getAppUser).not.toHaveBeenCalled();
      expect(mocks.getProfileSession).not.toHaveBeenCalled();
    }
  );

  it('holds an authenticated identity without a linked app user', async () => {
    mocks.getAppUser.mockResolvedValue(null);

    expect(await resolveMobileReadyProfile(request())).toMatchObject({
      ok: false,
      response: { status: 401 },
    });
    expect(mocks.getProfileSession).not.toHaveBeenCalled();
  });

  it.each([
    ['banned', profile, 403],
    ['suspended', profile, 403],
    ['active', null, 404],
    ['active', { ...profile, displayName: '' }, 404],
  ])(
    'preserves blocked and incomplete profile states',
    async (userStatus, candidateProfile, status) => {
      mocks.getProfileSession.mockResolvedValue({
        user: { userStatus },
        profile: candidateProfile,
      });
      expect(await resolveMobileReadyProfile(request())).toMatchObject({
        ok: false,
        response: { status },
      });
    }
  );

  it('preserves a missing app profile and surfaces unexpected profile errors', async () => {
    mocks.getProfileSession.mockRejectedValueOnce(
      new TypeError('User not found')
    );
    expect(await resolveMobileReadyProfile(request())).toMatchObject({
      ok: false,
      response: { status: 404 },
    });
    mocks.getProfileSession.mockRejectedValueOnce(
      new TypeError('Lookup failed')
    );
    await expect(resolveMobileReadyProfile(request())).rejects.toThrow(
      'Lookup failed'
    );
  });

  it('keeps the canonical user-only helper behavior for other mobile endpoints', async () => {
    await expect(getMobileSessionUserId(request())).resolves.toBe('app-user-1');
    mocks.getSession.mockRejectedValueOnce(new Error('Expired session'));
    await expect(getMobileSessionUserId(request())).resolves.toBeNull();
    expect(mocks.captureError).not.toHaveBeenCalled();
    mocks.getSession.mockRejectedValueOnce(new Error('Database unavailable'));
    await expect(getMobileSessionUserId(request())).resolves.toBeNull();
    expect(mocks.captureError).toHaveBeenCalledOnce();
  });
});

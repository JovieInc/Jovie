import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';

const hoisted = vi.hoisted(() => ({
  captureErrorMock: vi.fn(),
  getAppUrlMock: vi.fn(),
  getProfileUrlMock: vi.fn(),
  getMobileSessionUserIdMock: vi.fn(),
  getSessionContextMock: vi.fn(),
  isProfileCompleteMock: vi.fn(),
  isAppleWalletProfilePassAvailableMock: vi.fn(),
  checkAdminRoleMock: vi.fn(),
}));

vi.mock('@/lib/admin/roles', () => ({
  isAdmin: hoisted.checkAdminRoleMock,
}));

vi.mock('@/constants/domains', () => ({
  getAppUrl: hoisted.getAppUrlMock,
  getProfileUrl: hoisted.getProfileUrlMock,
}));

vi.mock('@/lib/auth/profile-completeness', () => ({
  isProfileComplete: hoisted.isProfileCompleteMock,
}));

vi.mock('@/lib/auth/session', () => {
  return {
    getSessionContext: hoisted.getSessionContextMock,
    SESSION_ERRORS: {
      USER_NOT_FOUND: 'User not found',
    },
  };
});

vi.mock('@/lib/error-tracking', () => ({
  captureError: hoisted.captureErrorMock,
}));

vi.mock('@/lib/mobile/session-auth', () => ({
  getMobileSessionUserId: hoisted.getMobileSessionUserIdMock,
}));

vi.mock('@/lib/wallet/apple/profile-pass', () => ({
  isAppleWalletProfilePassAvailable:
    hoisted.isAppleWalletProfilePassAvailableMock,
}));

const routeModulePromise = import('@/app/api/mobile/v1/me/route');

function makeRequest(options?: { readonly supportsWaitlistPending?: boolean }) {
  return new Request('https://jov.ie/api/mobile/v1/me', {
    headers: {
      Authorization: 'Bearer session-token',
      ...(options?.supportsWaitlistPending
        ? { 'X-Jovie-Mobile-Capabilities': 'waitlist_pending' }
        : {}),
    },
  });
}

const JOVIE_WORKSPACE = {
  id: 'customer',
  label: 'Jovie',
  href: '/app',
  brandVariant: 'jovie',
  role: 'primary',
  access: 'authenticated',
  shellOwner: 'jovie',
  chatOwner: 'jovie-chat',
  chatMode: null,
  selectedAgent: 'jovie',
  dataScope: 'customer',
  navigationDivergenceReason: null,
} as const;

const OVIE_WORKSPACE = {
  id: 'ov',
  label: 'OV',
  href: APP_ROUTES.OV,
  brandVariant: 'ov',
  role: 'secondary',
  access: 'admin',
  shellOwner: 'jovie',
  chatOwner: 'jovie-chat',
  chatMode: 'ov',
  selectedAgent: 'summer',
  dataScope: 'operator',
  navigationDivergenceReason: null,
} as const;

const JOVIE_ONLY_APP_SHELL = {
  launchWorkspaceId: 'customer',
  primaryWorkspaceId: 'customer',
  shellOwner: 'jovie',
  chatOwner: 'jovie-chat',
  workspaces: [JOVIE_WORKSPACE],
} as const;

describe('GET /api/mobile/v1/me', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.getMobileSessionUserIdMock.mockResolvedValue('user_123');
    hoisted.getAppUrlMock.mockReturnValue('https://jov.ie/app');
    hoisted.getProfileUrlMock.mockImplementation(
      (handle: string) => `https://jov.ie/${handle}`
    );
    hoisted.isProfileCompleteMock.mockReturnValue(true);
    hoisted.isAppleWalletProfilePassAvailableMock.mockResolvedValue(true);
    hoisted.checkAdminRoleMock.mockResolvedValue(false);
    vi.stubEnv('MOBILE_CHAT_RUNTIME_ENABLED', 'true');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns 401 when unauthenticated', async () => {
    hoisted.getMobileSessionUserIdMock.mockResolvedValue(null);

    const { GET } = await routeModulePromise;
    const response = await GET(makeRequest());

    expect(response.status).toBe(401);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: 'Unauthorized',
    });
  });

  it('keeps the legacy onboarding state for waitlisted clients without the capability', async () => {
    hoisted.getSessionContextMock.mockResolvedValue({
      user: {
        userStatus: 'waitlist_pending',
      },
      profile: null,
    });

    const { GET } = await routeModulePromise;
    const response = await GET(makeRequest());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      state: 'needs_onboarding',
    });
  });

  it('returns 403 for banned users', async () => {
    hoisted.getSessionContextMock.mockResolvedValue({
      user: {
        userStatus: 'banned',
      },
      profile: null,
    });

    const { GET } = await routeModulePromise;
    const response = await GET(makeRequest());

    expect(response.status).toBe(403);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: 'Forbidden',
    });
  });

  it('returns a ready payload for complete profiles', async () => {
    hoisted.getSessionContextMock.mockResolvedValue({
      user: {
        userStatus: 'active',
      },
      profile: {
        id: 'profile_123',
        username: 'djshadow',
        usernameNormalized: 'djshadow',
        displayName: 'DJ Shadow',
        avatarUrl: 'https://cdn.jov.ie/avatar.png',
        isPublic: true,
        onboardingCompletedAt: new Date('2026-04-01T00:00:00.000Z'),
      },
    });

    const { GET } = await routeModulePromise;
    const response = await GET(makeRequest());
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(data).toEqual({
      state: 'ready',
      profileId: 'profile_123',
      displayName: 'DJ Shadow',
      username: 'djshadow',
      publicProfileUrl: 'https://jov.ie/djshadow',
      qrPayload: 'https://jov.ie/djshadow',
      avatarUrl: 'https://cdn.jov.ie/avatar.png',
      continueOnWebUrl: 'https://jov.ie/app',
      appleWalletProfilePassAvailable: true,
      chatEnabled: true,
      isAdmin: false,
      appShell: JOVIE_ONLY_APP_SHELL,
    });
    // The whole session profile, so no field such as proofPending is lost.
    const session = await hoisted.getSessionContextMock.mock.results[0]?.value;
    expect(hoisted.isProfileCompleteMock).toHaveBeenCalledWith(session.profile);
  });

  it('reports chatEnabled for complete authenticated profiles without rollout env', async () => {
    vi.stubEnv('MOBILE_CHAT_RUNTIME_ENABLED', '');
    vi.stubEnv('MOBILE_CHAT_ALPHA_GATE_ENABLED', 'true');
    hoisted.getSessionContextMock.mockResolvedValue({
      user: {
        userStatus: 'active',
        isAdmin: false,
      },
      profile: {
        id: 'profile_123',
        username: 'djshadow',
        usernameNormalized: 'djshadow',
        displayName: 'DJ Shadow',
        avatarUrl: null,
        isPublic: true,
        onboardingCompletedAt: new Date('2026-04-01T00:00:00.000Z'),
      },
    });

    const { GET } = await routeModulePromise;
    const response = await GET(makeRequest());
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.profileId).toBe('profile_123');
    expect(data.chatEnabled).toBe(true);
  });

  it('returns isAdmin true only when the admin role check passes', async () => {
    hoisted.checkAdminRoleMock.mockResolvedValue(true);
    hoisted.getSessionContextMock.mockResolvedValue({
      user: {
        userStatus: 'active',
      },
      profile: {
        id: 'profile_123',
        username: 'tim',
        usernameNormalized: 'tim',
        displayName: 'Tim White',
        avatarUrl: null,
        isPublic: true,
        onboardingCompletedAt: new Date('2026-04-01T00:00:00.000Z'),
      },
    });

    const { GET } = await routeModulePromise;
    const response = await GET(makeRequest());
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.isAdmin).toBe(true);
    expect(data.appShell).toEqual({
      ...JOVIE_ONLY_APP_SHELL,
      workspaces: [JOVIE_WORKSPACE, OVIE_WORKSPACE],
    });
    expect(hoisted.checkAdminRoleMock).toHaveBeenCalledWith('user_123');
  });

  it('returns needs_onboarding when the DB user is missing', async () => {
    hoisted.getSessionContextMock.mockRejectedValue(
      new TypeError('User not found')
    );

    const { GET } = await routeModulePromise;
    const response = await GET(makeRequest());

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      state: 'needs_onboarding',
      displayName: null,
      username: null,
      publicProfileUrl: null,
      qrPayload: null,
      avatarUrl: null,
      continueOnWebUrl: 'https://jov.ie/app',
      appleWalletProfilePassAvailable: false,
      chatEnabled: false,
      isAdmin: false,
      appShell: JOVIE_ONLY_APP_SHELL,
    });
  });

  it('returns needs_onboarding when the profile is missing', async () => {
    hoisted.getSessionContextMock.mockResolvedValue({
      user: {
        userStatus: 'active',
      },
      profile: null,
    });

    const { GET } = await routeModulePromise;
    const response = await GET(makeRequest());

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      state: 'needs_onboarding',
      displayName: null,
      username: null,
      publicProfileUrl: null,
      qrPayload: null,
      avatarUrl: null,
      continueOnWebUrl: 'https://jov.ie/app',
      appleWalletProfilePassAvailable: false,
      chatEnabled: false,
      isAdmin: false,
      appShell: JOVIE_ONLY_APP_SHELL,
    });
  });

  it('returns waitlist_pending instead of an impossible profile-completion state', async () => {
    hoisted.getSessionContextMock.mockResolvedValue({
      user: {
        userStatus: 'waitlist_pending',
      },
      profile: null,
    });

    const { GET } = await routeModulePromise;
    const response = await GET(makeRequest({ supportsWaitlistPending: true }));

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      state: 'waitlist_pending',
      displayName: null,
      username: null,
      publicProfileUrl: null,
      qrPayload: null,
      avatarUrl: null,
      continueOnWebUrl: 'https://jov.ie/app',
      appleWalletProfilePassAvailable: false,
      chatEnabled: false,
      isAdmin: false,
      appShell: JOVIE_ONLY_APP_SHELL,
    });
  });

  it('returns needs_onboarding when the profile is incomplete', async () => {
    hoisted.isProfileCompleteMock.mockReturnValue(false);
    hoisted.getSessionContextMock.mockResolvedValue({
      user: {
        userStatus: 'active',
      },
      profile: {
        id: 'profile_123',
        username: 'djshadow',
        usernameNormalized: 'djshadow',
        displayName: 'DJ Shadow',
        avatarUrl: null,
        isPublic: true,
        onboardingCompletedAt: null,
      },
    });

    const { GET } = await routeModulePromise;
    const response = await GET(makeRequest());

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      state: 'needs_onboarding',
      displayName: 'DJ Shadow',
      username: 'djshadow',
      publicProfileUrl: null,
      qrPayload: null,
      avatarUrl: null,
      continueOnWebUrl: 'https://jov.ie/app',
      appleWalletProfilePassAvailable: false,
      chatEnabled: false,
      isAdmin: false,
      appShell: JOVIE_ONLY_APP_SHELL,
    });
  });

  it('returns 500 when an unexpected error occurs', async () => {
    hoisted.getSessionContextMock.mockRejectedValue(new Error('DB blew up'));

    const { GET } = await routeModulePromise;
    const response = await GET(makeRequest());

    expect(response.status).toBe(500);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: 'Internal server error',
    });
    expect(hoisted.captureErrorMock).toHaveBeenCalledWith(
      'Mobile me route failed',
      expect.any(Error),
      { route: '/api/mobile/v1/me' }
    );
  });
});

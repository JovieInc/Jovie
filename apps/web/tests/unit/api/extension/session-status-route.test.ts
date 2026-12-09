import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mockGetOptionalAuth = vi.hoisted(() => vi.fn());
const mockGetSessionContext = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth/cached', () => ({
  getOptionalAuth: mockGetOptionalAuth,
}));

vi.mock('@/lib/auth/session', () => ({
  getSessionContext: mockGetSessionContext,
}));

describe('GET /api/extension/session/status', () => {
  let GET: typeof import('@/app/api/extension/session/status/route').GET;

  beforeAll(async () => {
    ({ GET } = await import('@/app/api/extension/session/status/route'));
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns signed out when no Clerk session exists', async () => {
    mockGetOptionalAuth.mockResolvedValue({ userId: null });

    const response = await GET(
      new Request('http://localhost/api/extension/session/status')
    );
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json).toEqual({
      signedIn: false,
      profile: null,
    });
  });

  it('returns the profile summary for a signed-in session', async () => {
    mockGetOptionalAuth.mockResolvedValue({ userId: 'user_clerk_1' });
    mockGetSessionContext.mockResolvedValue({
      profile: {
        id: 'profile_1',
        displayName: 'Tim White',
        username: 'timwhite',
        usernameNormalized: 'timwhite',
        avatarUrl: 'https://img.example.com/tim.png',
      },
    });

    const response = await GET(
      new Request('http://localhost/api/extension/session/status')
    );
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json).toEqual({
      signedIn: true,
      profile: {
        id: 'profile_1',
        displayName: 'Tim White',
        username: 'timwhite',
        avatarUrl: 'https://img.example.com/tim.png',
      },
    });
  });

  it('distinguishes signed-in profileless users from signed-out users', async () => {
    mockGetOptionalAuth.mockResolvedValue({ userId: 'user_1' });
    mockGetSessionContext.mockResolvedValue({ profile: null });

    const response = await GET(
      new Request('https://jov.ie/api/extension/session/status')
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ signedIn: true, profile: null });
    expect(mockGetSessionContext).toHaveBeenCalledWith({
      clerkUserId: 'user_1',
      requireProfile: false,
    });
  });

  it('returns signed out when the session no longer resolves to a user', async () => {
    mockGetOptionalAuth.mockResolvedValue({ userId: 'user_1' });
    mockGetSessionContext.mockRejectedValue(new TypeError('User not found'));

    const response = await GET(
      new Request('https://jov.ie/api/extension/session/status')
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ signedIn: false, profile: null });
  });

  it('returns a JSON 500 when auth is unavailable, rather than signing out', async () => {
    mockGetOptionalAuth.mockRejectedValue(new Error('internal detail'));

    const response = await GET(
      new Request('https://jov.ie/api/extension/session/status')
    );
    expect(response.status).toBe(500);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      error: 'Unable to load extension session status.',
    });
  });
});

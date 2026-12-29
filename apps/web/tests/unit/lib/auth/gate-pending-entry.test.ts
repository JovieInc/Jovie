import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  select: vi.fn(),
  getSession: vi.fn(),
  captureError: vi.fn(),
}));

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('@/lib/auth/better-auth', () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock('@/lib/auth/dev-test-auth.server', () => ({
  getCachedDevTestAuthSession: async () => null,
}));
vi.mock('@/lib/db', () => ({ db: { select: mocks.select } }));
vi.mock('@/lib/error-tracking', () => ({
  captureError: mocks.captureError,
  captureCriticalError: vi.fn(),
}));
vi.mock('@/lib/waitlist/settings', () => ({
  isWaitlistGateEnabled: async () => true,
}));

import {
  getStartRouteRedirect,
  getWaitlistRouteRedirect,
} from '@/lib/auth/access-route-redirect';
import { resolveUserState } from '@/lib/auth/gate';
import { buildSignupWaitlistEntryValues } from '@/lib/waitlist/signup-entry';
import {
  activeDbUser,
  chainLimit,
  chainLimitRejecting,
} from './gate-db-fixtures';

/**
 * Sign-in writes a waitlist entry for every gated account before the person has
 * named an artist. Holding them on that entry was a dead end (JOV-17816).
 */
describe('a pending account and its waitlist entry', () => {
  // The exact row sign-in writes, so the two can't drift apart again.
  const atSignIn = buildSignupWaitlistEntryValues(
    'artist@example.com',
    new Date('2026-12-27T00:00:00Z')
  );
  const resolve = (entry: ReturnType<typeof chainLimit>) => {
    mocks.select
      .mockReturnValueOnce(
        chainLimit([
          activeDbUser({
            userStatus: 'waitlist_pending',
            waitlistEntryId: 'entry-1',
            profileId: null,
          }),
        ])
      )
      .mockReturnValueOnce(entry);
    return resolveUserState({ createDbUserIfMissing: false });
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({
      user: { id: 'ba_user_1', email: 'artist@example.com' },
      session: { id: 'sess_1' },
    });
  });

  it('stays in setup when only sign-in wrote the entry', async () => {
    const { state, redirectTo } = await resolve(chainLimit([atSignIn]));

    expect(state).toBe('NEEDS_WAITLIST_SUBMISSION');
    expect(redirectTo).toContain('/start');
    expect(getStartRouteRedirect(state)).toBeNull();
    expect(getWaitlistRouteRedirect(state)).toBe('/start');
  });

  it('is held once setup has sent the request', async () => {
    const { state, redirectTo } = await resolve(
      chainLimit([{ ...atSignIn, source: 'onboarding_chat_claim' }])
    );

    expect(state).toBe('WAITLIST_PENDING');
    expect(redirectTo).toBe('/waitlist');
    expect(getWaitlistRouteRedirect(state)).toBeNull();
  });

  it('goes to setup, and is reported, when the entry cannot be read', async () => {
    const { state } = await resolve(chainLimitRejecting(new Error('db down')));

    expect(state).toBe('NEEDS_WAITLIST_SUBMISSION');
    expect(mocks.captureError).toHaveBeenCalledTimes(1);
  });
});

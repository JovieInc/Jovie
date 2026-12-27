import { describe, expect, it, vi } from 'vitest';

const { accountStillNeedsSetup, resolveUserState } = vi.hoisted(() => ({
  accountStillNeedsSetup: vi.fn(),
  resolveUserState: vi.fn(),
}));

vi.mock('@/lib/auth/gate', () => ({ resolveUserState }));
vi.mock('@/lib/auth/request-session', () => ({
  getRequestSession: async () => null,
}));
vi.mock('@/lib/waitlist/held-admission', () => ({ accountStillNeedsSetup }));

import StartPage from './page';

/** The held step is a dead end for someone who has not named an artist yet. */
describe('/start for a pending account (JOV-17816)', () => {
  it.each([
    ['a new account with no artist yet', true, null],
    ['an artist whose request was sent', false, 'pending-account'],
    ['an entry that cannot be read', new Error('db down'), null],
  ])('holds only a sent request: %s', async (_who, needsSetup, held) => {
    resolveUserState.mockResolvedValueOnce({
      state: 'WAITLIST_PENDING',
      clerkUserId: 'pending-account',
      dbUserId: 'app-user',
    });
    accountStillNeedsSetup.mockImplementationOnce(async () => {
      if (needsSetup instanceof Error) throw needsSetup;
      return needsSetup;
    });

    const { props } = await StartPage();

    expect(accountStillNeedsSetup).toHaveBeenCalledWith('app-user');
    expect(props.isSignedIn).toBe(true);
    expect(props.savedWaitlistRequestIdentityId).toBe(held);
  });

  it('does not read the entry of an account that is not pending', async () => {
    accountStillNeedsSetup.mockClear();
    resolveUserState.mockResolvedValueOnce({
      state: 'NEEDS_ONBOARDING',
      clerkUserId: 'admitted-account',
      dbUserId: 'app-user',
    });

    const { props } = await StartPage();

    expect(accountStillNeedsSetup).not.toHaveBeenCalled();
    expect(props.savedWaitlistRequestIdentityId).toBeNull();
  });
});

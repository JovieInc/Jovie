import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  gateEnabled: true,
  waitlistAccess: {
    entryId: null as string | null,
    status: null as string | null,
  },
  signupEntry: { entryId: 'entry-signup', status: 'waitlisted' } as {
    entryId: string | null;
    status: string | null;
  },
  committed: false,
  insertedUser: { id: 'app-user-1' } as { id: string } | undefined,
  insertedValues: [] as Array<Record<string, unknown>>,
  insertSignupWaitlistEntry: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
vi.mock('@/lib/utils/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn() },
}));
vi.mock('@/lib/waitlist/settings', () => ({
  isWaitlistGateEnabled: async () => mocks.gateEnabled,
}));
vi.mock('@/lib/auth/waitlist-access', () => ({
  getWaitlistAccess: async (_email: string, tx?: unknown) =>
    tx ? mocks.signupEntry : mocks.waitlistAccess,
}));
vi.mock('@/lib/waitlist/signup-entry', () => ({
  insertSignupWaitlistEntry: mocks.insertSignupWaitlistEntry,
}));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: async (
    operation: (tx: unknown) => Promise<unknown>
  ) => {
    const { db } = await import('@/lib/db');
    const result = await operation(db);
    mocks.committed = true;
    return result;
  },
}));
vi.mock('@/lib/db', () => ({
  db: {
    // findByBetterAuthId: nobody provisioned yet.
    select: () => ({
      from: () => ({ where: () => ({ limit: async () => [] }) }),
    }),
    // adoptByVerifiedEmail: no Clerk-era row to adopt.
    update: () => ({
      set: () => ({ where: () => ({ returning: async () => [] }) }),
    }),
    insert: () => ({
      values: (values: Record<string, unknown>) => {
        mocks.insertedValues.push(values);
        return {
          onConflictDoNothing: () => ({
            returning: async () =>
              mocks.insertedUser ? [mocks.insertedUser] : [],
          }),
        };
      },
    }),
  },
}));

const input = {
  betterAuthUserId: 'ba-user-1',
  email: 'New.Artist@Example.com',
  emailVerified: true,
  name: 'New Artist',
};

describe('provisionAppUser sign-up waitlist entry', () => {
  beforeEach(() => {
    mocks.gateEnabled = true;
    mocks.waitlistAccess = { entryId: null, status: null };
    mocks.insertedUser = { id: 'app-user-1' };
    mocks.insertedValues.length = 0;
    mocks.signupEntry = { entryId: 'entry-signup', status: 'waitlisted' };
    mocks.committed = false;
    mocks.insertSignupWaitlistEntry.mockReset().mockResolvedValue(true);
  });

  it('gives a gated sign-up a waitlist entry so it can never be stranded', async () => {
    const { provisionAppUser } = await import('@/lib/auth/provision');

    await expect(provisionAppUser(input)).resolves.toBe('app-user-1');
    expect(mocks.insertedValues[0]).toMatchObject({
      userStatus: 'waitlist_pending',
      waitlistEntryId: 'entry-signup',
    });
    expect(mocks.insertSignupWaitlistEntry).toHaveBeenCalledWith(
      expect.any(Object),
      'new.artist@example.com'
    );
    expect(mocks.committed).toBe(true);
  });

  it('does not commit a new receipt when a concurrent user insert wins', async () => {
    mocks.insertedUser = undefined;
    const { provisionAppUser } = await import('@/lib/auth/provision');

    await expect(provisionAppUser(input)).resolves.toBeNull();
    expect(mocks.insertSignupWaitlistEntry).toHaveBeenCalledOnce();
    expect(mocks.committed).toBe(false);
  });

  it('does not insert a pending app user when the receipt cannot be read', async () => {
    mocks.signupEntry = { entryId: null, status: null };
    const { provisionAppUser } = await import('@/lib/auth/provision');

    await expect(provisionAppUser(input)).resolves.toBeNull();
    expect(mocks.insertedValues).toEqual([]);
    expect(mocks.committed).toBe(false);
  });

  it('creates no entry when the gate is off', async () => {
    mocks.gateEnabled = false;
    const { provisionAppUser } = await import('@/lib/auth/provision');

    await provisionAppUser(input);
    expect(mocks.insertedValues[0]).toMatchObject({
      userStatus: 'waitlist_approved',
    });
    expect(mocks.insertSignupWaitlistEntry).not.toHaveBeenCalled();
  });

  it('creates no entry for an already-approved waitlister', async () => {
    mocks.waitlistAccess = { entryId: 'entry-1', status: 'approved' };
    const { provisionAppUser } = await import('@/lib/auth/provision');

    await provisionAppUser(input);
    expect(mocks.insertedValues[0]).toMatchObject({
      userStatus: 'waitlist_approved',
    });
    expect(mocks.insertSignupWaitlistEntry).not.toHaveBeenCalled();
  });
});

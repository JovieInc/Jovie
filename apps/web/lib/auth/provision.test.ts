import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockFindLimit,
  mockInsertReturning,
  mockIsWaitlistGateEnabled,
  mockGetWaitlistAccess,
  mockCaptureError,
} = vi.hoisted(() => ({
  mockFindLimit: vi.fn(),
  mockInsertReturning: vi.fn(),
  mockIsWaitlistGateEnabled: vi.fn(),
  mockGetWaitlistAccess: vi.fn(),
  mockCaptureError: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('server-only', () => ({}));

// The signup price lock has its own suite; keep this unit off the database.
const mockInsertSignupWaitlistEntry = vi.hoisted(() => vi.fn());
vi.mock('@/lib/waitlist/signup-entry', () => ({
  insertSignupWaitlistEntry: mockInsertSignupWaitlistEntry,
}));

const mockTransactionUserValues = vi.hoisted(() => vi.fn());
const mockEnsurePriceLockForUserSafely = vi.hoisted(() => vi.fn());
vi.mock('@/lib/billing/price-lock.server', () => ({
  ensurePriceLockForUserSafely: mockEnsurePriceLockForUserSafely,
}));

vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: mockFindLimit,
        }),
      }),
    }),
    insert: () => ({
      values: (row: { userStatus?: string }) => {
        mockInsertReturning.mockImplementation(async () => [
          { id: 'user-new', userStatus: row.userStatus },
        ]);
        return {
          onConflictDoNothing: () => ({
            returning: mockInsertReturning,
          }),
        };
      },
    }),
    update: () => ({
      set: () => ({
        where: () => ({
          returning: vi.fn().mockResolvedValue([]),
        }),
      }),
    }),
  },
}));

vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: async (fn: (tx: unknown) => Promise<unknown>) =>
    fn({
      insert: () => ({
        values: mockTransactionUserValues,
      }),
    }),
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: mockCaptureError,
}));

vi.mock('@/lib/waitlist/settings', () => ({
  isWaitlistGateEnabled: mockIsWaitlistGateEnabled,
}));

vi.mock('./waitlist-access', () => ({
  getWaitlistAccess: mockGetWaitlistAccess,
}));

import { provisionAppUser } from './provision';

describe('provisionAppUser waitlist gate (JOV-6449)', () => {
  beforeEach(() => {
    mockFindLimit.mockReset().mockResolvedValue([]);
    mockInsertReturning.mockReset();
    mockIsWaitlistGateEnabled.mockReset();
    mockGetWaitlistAccess.mockReset();
    mockCaptureError.mockClear();
    mockInsertSignupWaitlistEntry.mockReset().mockResolvedValue(true);
    mockTransactionUserValues.mockReset().mockReturnValue({
      onConflictDoNothing: () => ({ returning: mockInsertReturning }),
    });
  });

  it('does not read waitlist when the launch gate is off', async () => {
    mockIsWaitlistGateEnabled.mockResolvedValue(false);
    mockGetWaitlistAccess.mockRejectedValue(
      new Error('waitlist table unavailable')
    );

    await expect(
      provisionAppUser({
        betterAuthUserId: 'ba-user-1',
        email: 'artist@example.com',
        emailVerified: false,
        name: 'Artist',
      })
    ).resolves.toBe('user-new');

    expect(mockIsWaitlistGateEnabled).toHaveBeenCalledOnce();
    expect(mockGetWaitlistAccess).not.toHaveBeenCalled();
    expect(mockInsertReturning).toHaveBeenCalledOnce();
    expect(mockEnsurePriceLockForUserSafely).toHaveBeenCalledWith(
      'user-new',
      'signup'
    );
  });

  it.each([true, false])(
    'links the receipt when signup creates it (%s)',
    async created => {
      mockInsertSignupWaitlistEntry.mockResolvedValue(created);
      mockIsWaitlistGateEnabled.mockResolvedValue(true);
      mockGetWaitlistAccess
        .mockResolvedValueOnce({ entryId: null, status: null })
        .mockResolvedValueOnce({
          entryId: 'entry-signup',
          status: 'waitlisted',
        });
      mockInsertReturning.mockResolvedValueOnce([{ id: 'user-new' }]);

      await expect(
        provisionAppUser({
          betterAuthUserId: 'ba-user-3',
          email: 'Artist@example.com',
          emailVerified: false,
        })
      ).resolves.toBe('user-new');

      const tx = mockInsertSignupWaitlistEntry.mock.calls[0]?.[0];
      expect(tx).toBeDefined();
      expect(mockInsertSignupWaitlistEntry).toHaveBeenCalledWith(
        tx,
        'artist@example.com'
      );
      expect(mockGetWaitlistAccess).toHaveBeenLastCalledWith(
        'artist@example.com',
        tx
      );
      expect(mockTransactionUserValues).toHaveBeenCalledWith(
        expect.objectContaining({
          waitlistEntryId: 'entry-signup',
          userStatus: 'waitlist_pending',
        })
      );
    }
  );

  it('reads waitlist only after the launch gate is on', async () => {
    mockIsWaitlistGateEnabled.mockResolvedValue(true);
    mockGetWaitlistAccess.mockResolvedValue({
      entryId: 'entry-1',
      status: 'approved',
    });

    await expect(
      provisionAppUser({
        betterAuthUserId: 'ba-user-2',
        email: 'approved@example.com',
        emailVerified: false,
        name: 'Approved',
      })
    ).resolves.toBe('user-new');

    expect(mockGetWaitlistAccess).toHaveBeenCalledExactlyOnceWith(
      'approved@example.com'
    );
  });
});

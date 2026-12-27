/**
 * Customer Sync Tests - Successful Queries & Selective Field Retrieval
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  mockBillingAuditLog,
  mockDb,
  mockDbSelect,
  mockUsersTable,
} from './customer-sync.test-utils';

// vi.mock calls are hoisted — these must be in the test file itself
vi.mock('@/lib/db', () => ({ db: mockDb }));
vi.mock('@/lib/db/client/connection', () => ({
  db: mockDb,
  initializeDb: vi.fn(),
  getDb: vi.fn(),
  getPoolMetrics: vi.fn(),
  getPoolState: vi.fn(),
}));
vi.mock('@/lib/db/schema', () => ({
  users: mockUsersTable,
  billingAuditLog: mockBillingAuditLog,
}));
vi.mock('@/lib/db/schema/auth', () => ({
  users: mockUsersTable,
  billingAuditLog: mockBillingAuditLog,
}));
// Loaded here, not from the import above: the module can be asked for first.
vi.mock('@/lib/error-tracking', async () => {
  const { mockCaptureCriticalError } = await import(
    './customer-sync.test-utils'
  );
  return {
    captureCriticalError: mockCaptureCriticalError,
    captureWarning: vi.fn(),
  };
});
vi.mock('server-only', () => ({}));
vi.mock('@clerk/nextjs/server', () => ({ auth: vi.fn() }));
vi.mock('@/lib/auth/cached', () => ({ getCachedAuth: vi.fn() }));
vi.mock('@/lib/auth/session', () => ({ withDbSession: vi.fn() }));
vi.mock('@/lib/stripe/client', () => ({
  stripe: { customers: { retrieve: vi.fn(), update: vi.fn() } },
  getOrCreateCustomer: vi.fn(),
}));
vi.mock('drizzle-orm', () => ({
  eq: vi.fn((a: unknown, b: unknown) => ({ type: 'eq', left: a, right: b })),
  and: vi.fn((...args: unknown[]) => ({ type: 'and', conditions: args })),
  or: vi.fn((...args: unknown[]) => ({ type: 'or', conditions: args })),
  sql: vi.fn((strings: unknown, ...values: unknown[]) => ({
    type: 'sql',
    strings,
    values,
  })),
}));

import {
  BILLING_FIELDS_CUSTOMER,
  BILLING_FIELDS_FULL,
  BILLING_FIELDS_STATUS,
  fetchUserBillingData,
  fetchUserBillingDataByIdentity,
} from '@/lib/stripe/customer-sync';

describe('fetchUserBillingData - Queries', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('successful queries', () => {
    it('falls back from legacy Clerk id to app user id for Better Auth Stripe metadata', async () => {
      const where = vi
        .fn()
        .mockReturnValueOnce({ limit: vi.fn().mockResolvedValue([]) })
        .mockReturnValueOnce({
          limit: vi.fn().mockResolvedValue([
            {
              id: '6ba7b810-9dad-11d1-80b4-00c04fd430c8',
              isPro: false,
              plan: 'free',
              stripeCustomerId: 'cus_better_auth',
              stripeSubscriptionId: null,
              stripePriceId: null,
              billingVersion: 1,
              lastBillingEventAt: null,
            },
          ]),
        });
      mockDbSelect.mockReturnValue({
        from: vi.fn().mockReturnValue({ where }),
      });

      const result = await fetchUserBillingDataByIdentity({
        userIdentity: '6ba7b810-9dad-11d1-80b4-00c04fd430c8',
        fields: BILLING_FIELDS_STATUS,
      });

      expect(result.success).toBe(true);
      expect(result.data?.id).toBe('6ba7b810-9dad-11d1-80b4-00c04fd430c8');
      expect(where).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ left: mockUsersTable.clerkId })
      );
      expect(where).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ left: mockUsersTable.id })
      );
    });

    it.each([
      [[], { success: false, error: 'User not found' }],
      [[{ id: 'app_owner' }], { success: true, data: { id: 'app_owner' } }],
    ] as const)(
      'checks both provider links after missing Clerk metadata (%j)',
      async (providerRows, expected) => {
        const where = vi
          .fn()
          .mockReturnValueOnce({ limit: vi.fn().mockResolvedValue([]) })
          .mockReturnValueOnce({
            limit: vi.fn().mockResolvedValue(providerRows),
          });
        mockDbSelect.mockReturnValue({
          from: vi.fn().mockReturnValue({ where }),
        });

        await expect(
          fetchUserBillingDataByIdentity({
            userIdentity: 'user_absent',
            fields: ['id'],
            stripeSubscription: {
              customerId: 'cus_fixture',
              subscriptionId: 'sub_fixture',
            },
          })
        ).resolves.toEqual(expected);

        expect(where).toHaveBeenCalledTimes(2);
        expect(where).toHaveBeenNthCalledWith(2, {
          type: 'or',
          conditions: [
            {
              type: 'eq',
              left: mockUsersTable.stripeCustomerId,
              right: 'cus_fixture',
            },
            {
              type: 'eq',
              left: mockUsersTable.stripeSubscriptionId,
              right: 'sub_fixture',
            },
          ],
        });
      }
    );

    it('keeps legacy Clerk metadata on the single-query path', async () => {
      const where = vi.fn().mockReturnValue({
        limit: vi.fn().mockResolvedValue([
          {
            id: 'legacy-user-uuid',
            isPro: true,
            plan: 'pro',
            stripeCustomerId: 'cus_legacy',
            stripeSubscriptionId: 'sub_legacy',
            stripePriceId: 'price_legacy',
            billingVersion: 4,
            lastBillingEventAt: null,
          },
        ]),
      });
      mockDbSelect.mockReturnValue({
        from: vi.fn().mockReturnValue({ where }),
      });

      const result = await fetchUserBillingDataByIdentity({
        userIdentity: 'user_legacy_clerk',
        fields: BILLING_FIELDS_STATUS,
      });

      expect(result.success).toBe(true);
      expect(result.data?.id).toBe('legacy-user-uuid');
      expect(where).toHaveBeenCalledTimes(1);
      expect(where).toHaveBeenCalledWith(
        expect.objectContaining({ left: mockUsersTable.clerkId })
      );
    });

    it('returns all fields with default field selection (BILLING_FIELDS_FULL)', async () => {
      const mockUser = {
        id: 'user-uuid-123',
        email: 'test@example.com',
        isAdmin: false,
        isPro: true,
        plan: 'pro',
        stripeCustomerId: 'cus_123',
        stripeSubscriptionId: 'sub_456',
        stripePriceId: 'price_123',
        trialEndsAt: new Date('2024-01-25'),
        billingVersion: 2,
        lastBillingEventAt: new Date('2024-01-15'),
      };

      mockDbSelect.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([mockUser]),
          }),
        }),
      });

      const result = await fetchUserBillingData({
        clerkUserId: 'clerk_user_123',
      });

      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockUser);
      expect(result.error).toBeUndefined();
      expect(mockDbSelect).toHaveBeenCalledTimes(1);
      expect(mockDbSelect).toHaveBeenCalledWith(
        expect.objectContaining({ trialEndsAt: mockUsersTable.trialEndsAt })
      );
    });

    it('returns all fields with explicit BILLING_FIELDS_FULL', async () => {
      const mockUser = {
        id: 'user-uuid-456',
        email: 'pro@example.com',
        isAdmin: true,
        isPro: true,
        plan: 'pro',
        stripeCustomerId: 'cus_789',
        stripeSubscriptionId: 'sub_012',
        stripePriceId: 'price_012',
        trialEndsAt: new Date('2024-03-01'),
        billingVersion: 5,
        lastBillingEventAt: new Date('2024-02-20'),
      };

      mockDbSelect.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([mockUser]),
          }),
        }),
      });

      const result = await fetchUserBillingData({
        clerkUserId: 'clerk_user_456',
        fields: BILLING_FIELDS_FULL,
      });

      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockUser);
      expect(result.error).toBeUndefined();
    });

    it('returns admin user data correctly', async () => {
      const mockAdminUser = {
        id: 'admin-uuid',
        email: 'admin@example.com',
        isAdmin: true,
        isPro: true,
        stripeCustomerId: 'cus_admin',
        stripeSubscriptionId: 'sub_admin',
        billingVersion: 1,
        lastBillingEventAt: null,
      };

      mockDbSelect.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([mockAdminUser]),
          }),
        }),
      });

      const result = await fetchUserBillingData({
        clerkUserId: 'clerk_admin',
      });

      expect(result.success).toBe(true);
      expect(result.data?.isAdmin).toBe(true);
      expect(result.data?.isPro).toBe(true);
    });

    it('returns free user data correctly', async () => {
      const mockFreeUser = {
        id: 'free-uuid',
        email: 'free@example.com',
        isAdmin: false,
        isPro: false,
        stripeCustomerId: null,
        stripeSubscriptionId: null,
        billingVersion: 1,
        lastBillingEventAt: null,
      };

      mockDbSelect.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([mockFreeUser]),
          }),
        }),
      });

      const result = await fetchUserBillingData({
        clerkUserId: 'clerk_free',
      });

      expect(result.success).toBe(true);
      expect(result.data?.isPro).toBe(false);
      expect(result.data?.stripeCustomerId).toBeNull();
      expect(result.data?.stripeSubscriptionId).toBeNull();
    });
  });

  describe('selective field retrieval', () => {
    it('returns only status fields with BILLING_FIELDS_STATUS', async () => {
      const mockStatusFields = {
        id: 'user-uuid-status',
        isPro: true,
        stripeCustomerId: 'cus_status',
        stripeSubscriptionId: 'sub_status',
        billingVersion: 3,
        lastBillingEventAt: new Date('2024-03-01'),
      };

      mockDbSelect.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([mockStatusFields]),
          }),
        }),
      });

      const result = await fetchUserBillingData({
        clerkUserId: 'clerk_status_user',
        fields: BILLING_FIELDS_STATUS,
      });

      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockStatusFields);
      // BILLING_FIELDS_STATUS should not include email or isAdmin
      expect(result.data).not.toHaveProperty('email');
      expect(result.data).not.toHaveProperty('isAdmin');
    });

    it('returns only customer fields with BILLING_FIELDS_CUSTOMER', async () => {
      const mockCustomerFields = {
        id: 'user-uuid-customer',
        email: 'customer@example.com',
        stripeCustomerId: 'cus_customer',
        billingVersion: 1,
      };

      mockDbSelect.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([mockCustomerFields]),
          }),
        }),
      });

      const result = await fetchUserBillingData({
        clerkUserId: 'clerk_customer_user',
        fields: BILLING_FIELDS_CUSTOMER,
      });

      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockCustomerFields);
      // BILLING_FIELDS_CUSTOMER should not include isPro, isAdmin, etc
      expect(result.data).not.toHaveProperty('isPro');
      expect(result.data).not.toHaveProperty('isAdmin');
      expect(result.data).not.toHaveProperty('stripeSubscriptionId');
    });

    it('returns custom field selection', async () => {
      const mockCustomFields = {
        id: 'user-uuid-custom',
        isPro: true,
      };

      mockDbSelect.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([mockCustomFields]),
          }),
        }),
      });

      const result = await fetchUserBillingData({
        clerkUserId: 'clerk_custom_user',
        fields: ['id', 'isPro'] as const,
      });

      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockCustomFields);
      expect(result.data).not.toHaveProperty('email');
      expect(result.data).not.toHaveProperty('stripeCustomerId');
    });

    it('returns single field selection', async () => {
      const mockSingleField = {
        isPro: false,
      };

      mockDbSelect.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([mockSingleField]),
          }),
        }),
      });

      const result = await fetchUserBillingData({
        clerkUserId: 'clerk_single_field',
        fields: ['isPro'] as const,
      });

      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockSingleField);
    });
  });
});

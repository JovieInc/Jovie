import type Stripe from 'stripe';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Hoisted mocks
const { mockDb, mockCaptureWarning, mockRevalidatePath, mockGetRedis } =
  vi.hoisted(() => ({
    mockDb: {
      select: vi.fn(),
    },
    mockCaptureWarning: vi.fn(),
    mockRevalidatePath: vi.fn(),
    mockGetRedis: vi.fn(),
  }));

vi.mock('@/lib/db', () => ({
  db: mockDb,
}));

vi.mock('@/lib/db/schema', () => ({
  users: {
    clerkId: 'clerk_id_column',
    stripeCustomerId: 'stripe_customer_id_column',
  },
}));

vi.mock('@/lib/error-tracking', () => ({
  captureWarning: mockCaptureWarning,
}));

vi.mock('@/lib/redis', () => ({
  getRedis: mockGetRedis,
}));

vi.mock('next/cache', () => ({
  revalidatePath: mockRevalidatePath,
}));

// Import after mocks
import {
  extractStripeObjectId,
  extractSubscriptionIdFromInvoice,
  getCustomerId,
  getStripeObjectId,
  getUserIdFromStripeCustomer,
  invalidateBillingCache,
  isFullyRefundedCharge,
  isLatestSubscriptionInvoice,
  stripeTimestampToDate,
} from '@/lib/stripe/webhooks/utils';

describe('Stripe webhook utils', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetRedis.mockReturnValue(null);
  });

  describe('getStripeObjectId', () => {
    it('extracts id from subscription event', () => {
      const event = {
        id: 'evt_123',
        type: 'customer.subscription.created',
        data: {
          object: {
            id: 'sub_123abc',
            status: 'active',
          },
        },
      } as Stripe.Event;

      expect(getStripeObjectId(event)).toBe('sub_123abc');
    });

    it('extracts id from checkout session event', () => {
      const event = {
        id: 'evt_456',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_test_789',
            customer: 'cus_123',
          },
        },
      } as Stripe.Event;

      expect(getStripeObjectId(event)).toBe('cs_test_789');
    });

    it('extracts id from invoice event', () => {
      const event = {
        id: 'evt_invoice',
        type: 'invoice.payment_succeeded',
        data: {
          object: {
            id: 'in_123xyz',
            customer: 'cus_456',
          },
        },
      } as Stripe.Event;

      expect(getStripeObjectId(event)).toBe('in_123xyz');
    });

    it('returns null when data.object is undefined', () => {
      const event = {
        id: 'evt_no_object',
        type: 'some.event',
        data: {},
      } as unknown as Stripe.Event;

      expect(getStripeObjectId(event)).toBeNull();
    });

    it('returns null when data.object has no id', () => {
      const event = {
        id: 'evt_no_id',
        type: 'some.event',
        data: {
          object: {
            status: 'active',
          },
        },
      } as unknown as Stripe.Event;

      expect(getStripeObjectId(event)).toBeNull();
    });

    it('returns null when id is not a string', () => {
      const event = {
        id: 'evt_wrong_type',
        type: 'some.event',
        data: {
          object: {
            id: 12345,
          },
        },
      } as unknown as Stripe.Event;

      expect(getStripeObjectId(event)).toBeNull();
    });

    it('returns null when id is empty string', () => {
      const event = {
        id: 'evt_empty_id',
        type: 'some.event',
        data: {
          object: {
            id: '',
          },
        },
      } as unknown as Stripe.Event;

      expect(getStripeObjectId(event)).toBeNull();
    });
  });

  describe('stripeTimestampToDate', () => {
    it('converts Unix timestamp to Date', () => {
      const timestamp = 1640000000; // 2021-12-20T11:33:20.000Z
      const date = stripeTimestampToDate(timestamp);

      expect(date.toISOString()).toBe('2021-12-20T11:33:20.000Z');
    });

    it('converts current timestamp correctly', () => {
      const now = Math.floor(Date.now() / 1000);
      const date = stripeTimestampToDate(now);

      // Should be within 1 second of current time
      const diff = Math.abs(date.getTime() - Date.now());
      expect(diff).toBeLessThan(1000);
    });

    it('handles epoch (0) timestamp', () => {
      const date = stripeTimestampToDate(0);
      expect(date.toISOString()).toBe('1970-01-01T00:00:00.000Z');
    });

    it('handles future timestamps', () => {
      const futureTimestamp = 2000000000; // 2033-05-18T03:33:20.000Z
      const date = stripeTimestampToDate(futureTimestamp);

      expect(date.toISOString()).toBe('2033-05-18T03:33:20.000Z');
    });
  });

  describe('getCustomerId', () => {
    it('returns string customer ID directly', () => {
      expect(getCustomerId('cus_123abc')).toBe('cus_123abc');
    });

    it('extracts id from expanded Customer object', () => {
      const customer = {
        id: 'cus_expanded',
        object: 'customer',
        email: 'test@example.com',
        name: 'Test User',
      } as Stripe.Customer;

      expect(getCustomerId(customer)).toBe('cus_expanded');
    });

    it('extracts id from DeletedCustomer object', () => {
      const deletedCustomer = {
        id: 'cus_deleted',
        object: 'customer',
        deleted: true,
      } as Stripe.DeletedCustomer;

      expect(getCustomerId(deletedCustomer)).toBe('cus_deleted');
    });

    it('returns null for null customer', () => {
      expect(getCustomerId(null)).toBeNull();
    });

    it('returns null for undefined', () => {
      // Test with explicit undefined cast to simulate edge case
      expect(getCustomerId(undefined as unknown as null)).toBeNull();
    });

    it('returns null for empty string', () => {
      expect(getCustomerId('')).toBeNull();
    });

    it('returns null for object without id', () => {
      const malformedCustomer = {
        email: 'test@example.com',
      } as unknown as Stripe.Customer;

      expect(getCustomerId(malformedCustomer)).toBeNull();
    });
  });

  describe('getUserIdFromStripeCustomer', () => {
    it('returns clerk user id when found in database', async () => {
      // Setup mock chain
      mockDb.select.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([{ clerkId: 'user_abc123' }]),
          }),
        }),
      });

      const result = await getUserIdFromStripeCustomer('cus_123');

      expect(result).toBe('user_abc123');
      expect(mockDb.select).toHaveBeenCalled();
    });

    it('returns null when user not found', async () => {
      mockDb.select.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([]),
          }),
        }),
      });

      const result = await getUserIdFromStripeCustomer('cus_unknown');

      expect(result).toBeNull();
    });

    it('returns null when user has no clerkId', async () => {
      mockDb.select.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([{ clerkId: null }]),
          }),
        }),
      });

      const result = await getUserIdFromStripeCustomer('cus_no_clerk');

      expect(result).toBeNull();
    });

    it('throws on database error so webhook retries', async () => {
      const dbError = new Error('Database connection failed');

      mockDb.select.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockRejectedValue(dbError),
          }),
        }),
      });

      await expect(getUserIdFromStripeCustomer('cus_error')).rejects.toThrow(
        'Database connection failed'
      );
    });
  });

  describe('invalidateBillingCache', () => {
    it('revalidates all billing-related paths', async () => {
      await invalidateBillingCache();

      expect(mockRevalidatePath).toHaveBeenCalledTimes(3);
      expect(mockRevalidatePath).toHaveBeenCalledWith('/app');
      expect(mockRevalidatePath).toHaveBeenCalledWith('/billing');
      expect(mockRevalidatePath).toHaveBeenCalledWith('/app/settings');
    });

    it('can be called multiple times', async () => {
      await invalidateBillingCache();
      await invalidateBillingCache();

      expect(mockRevalidatePath).toHaveBeenCalledTimes(6);
    });

    it('deletes user billing status cache entry when userId is provided', async () => {
      const mockRedis = { del: vi.fn().mockResolvedValue(1) };
      mockGetRedis.mockReturnValue(mockRedis);

      await invalidateBillingCache('user_123');

      expect(mockRedis.del).toHaveBeenCalledWith('billing:status:v1:user_123');
    });

    it('bumps the cache generation before deleting, so a late stale SET is never served', async () => {
      const calls: string[] = [];
      const mockRedis = {
        incr: vi.fn(async (key: string) => {
          calls.push(`incr ${key}`);
          return 1;
        }),
        expire: vi.fn().mockResolvedValue(1),
        del: vi.fn(async (key: string) => {
          calls.push(`del ${key}`);
          return 1;
        }),
      };
      mockGetRedis.mockReturnValue(mockRedis);

      await invalidateBillingCache('user_123');

      expect(calls).toEqual([
        'incr billing:status:generation:v1:user_123',
        'del billing:status:v1:user_123',
      ]);
    });
  });

  describe('extractStripeObjectId', () => {
    it('returns a string id', () => {
      expect(extractStripeObjectId('in_123')).toBe('in_123');
    });

    it('extracts id from an expanded object', () => {
      expect(extractStripeObjectId({ id: 'ch_123' })).toBe('ch_123');
    });

    it('returns null for empty or invalid values', () => {
      expect(extractStripeObjectId('')).toBeNull();
      expect(extractStripeObjectId(null)).toBeNull();
      expect(extractStripeObjectId({ id: 12 })).toBeNull();
    });
  });

  describe('extractSubscriptionIdFromInvoice', () => {
    it('reads subscription from parent.subscription_details', () => {
      const invoice = {
        id: 'in_new',
        parent: {
          subscription_details: { subscription: 'sub_parent' },
        },
      } as Stripe.Invoice;

      expect(extractSubscriptionIdFromInvoice(invoice)).toBe('sub_parent');
    });

    it('falls back to the legacy top-level subscription field', () => {
      const invoice = {
        id: 'in_legacy',
        subscription: 'sub_legacy',
      } as unknown as Stripe.Invoice;

      expect(extractSubscriptionIdFromInvoice(invoice)).toBe('sub_legacy');
    });

    it('returns null when the invoice has no subscription', () => {
      const invoice = { id: 'in_one_time' } as Stripe.Invoice;
      expect(extractSubscriptionIdFromInvoice(invoice)).toBeNull();
    });
  });

  describe('isFullyRefundedCharge', () => {
    it('treats Stripe refunded=true as a full refund', () => {
      expect(
        isFullyRefundedCharge({
          refunded: true,
          amount: 1999,
          amount_refunded: 1999,
        })
      ).toBe(true);
    });

    it('treats amount_refunded covering amount as a full refund', () => {
      expect(
        isFullyRefundedCharge({
          refunded: false,
          amount: 1999,
          amount_refunded: 1999,
        })
      ).toBe(true);
    });

    it('does not treat a partial refund as fully refunded', () => {
      expect(
        isFullyRefundedCharge({
          refunded: false,
          amount: 1999,
          amount_refunded: 500,
        })
      ).toBe(false);
    });
  });

  describe('isLatestSubscriptionInvoice', () => {
    it('matches the subscription latest_invoice id', () => {
      expect(
        isLatestSubscriptionInvoice(
          { id: 'in_latest' },
          { latest_invoice: 'in_latest' }
        )
      ).toBe(true);
    });

    it('rejects historical invoices', () => {
      expect(
        isLatestSubscriptionInvoice(
          { id: 'in_old' },
          { latest_invoice: { id: 'in_latest' } }
        )
      ).toBe(false);
    });
  });
});

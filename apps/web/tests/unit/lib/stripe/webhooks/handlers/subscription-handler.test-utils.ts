/**
 * Shared test utilities for subscription handler tests
 */
import type Stripe from 'stripe';
import { vi } from 'vitest';
import type { WebhookContext } from '@/lib/stripe/webhooks/types';

// Hoisted mocks - must be defined before vi.mock calls
const hoisted = vi.hoisted(() => ({
  mockGetUserIdFromStripeCustomer: vi.fn(),
  mockInvalidateBillingCache: vi.fn(),
  mockUpdateUserBillingStatus: vi.fn(),
  mockGetPlanFromPriceId: vi.fn(),
  mockCaptureCriticalError: vi.fn(),
  mockLogFallback: vi.fn(),
  mockAttributeLeadPaidConversionByAppUserId: vi.fn(),
  mockExpireReferralOnChurn: vi.fn(),
  mockEnqueuePaidWelcomeAfterEntitlement: vi.fn(),
  mockNotifySlackUpgrade: vi.fn(),
  mockNotifySlackCancellation: vi.fn(),
  mockAdmitPaidUser: vi.fn(),
}));

export const mockGetUserIdFromStripeCustomer =
  hoisted.mockGetUserIdFromStripeCustomer;
export const mockInvalidateBillingCache = hoisted.mockInvalidateBillingCache;
export const mockUpdateUserBillingStatus = hoisted.mockUpdateUserBillingStatus;
export const mockGetPlanFromPriceId = hoisted.mockGetPlanFromPriceId;
export const mockCaptureCriticalError = hoisted.mockCaptureCriticalError;
export const mockLogFallback = hoisted.mockLogFallback;
export const mockAttributeLeadPaidConversionByAppUserId =
  hoisted.mockAttributeLeadPaidConversionByAppUserId;
export const mockExpireReferralOnChurn = hoisted.mockExpireReferralOnChurn;
export const mockEnqueuePaidWelcomeAfterEntitlement =
  hoisted.mockEnqueuePaidWelcomeAfterEntitlement;
export const mockNotifySlackUpgrade = hoisted.mockNotifySlackUpgrade;
export const mockNotifySlackCancellation = hoisted.mockNotifySlackCancellation;
export const mockAdmitPaidUser = hoisted.mockAdmitPaidUser;

// Setup mocks
vi.mock('@/lib/stripe/webhooks/utils', () => ({
  getUserIdFromStripeCustomer: mockGetUserIdFromStripeCustomer,
  invalidateBillingCache: mockInvalidateBillingCache,
  isActiveSubscription: (status: Stripe.Subscription.Status) =>
    status === 'active' || status === 'trialing',
  getCustomerId: (customer: string | { id: string } | null) => {
    if (!customer) return null;
    if (typeof customer === 'string') return customer;
    return customer.id;
  },
}));

vi.mock('@/lib/stripe/customer-sync', () => ({
  updateUserBillingStatus: mockUpdateUserBillingStatus,
}));

vi.mock('@/lib/stripe/config', () => ({
  getPlanFromPriceId: mockGetPlanFromPriceId,
}));

vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: mockCaptureCriticalError,
  logFallback: mockLogFallback,
}));

vi.mock('@/lib/leads/funnel-events', () => ({
  attributeLeadPaidConversionByAppUserId:
    mockAttributeLeadPaidConversionByAppUserId,
}));

vi.mock('@/lib/referrals/service', () => ({
  activateReferral: vi.fn().mockResolvedValue(undefined),
  expireReferralOnChurn: mockExpireReferralOnChurn,
}));

vi.mock('@/lib/claim/claim-verification.server', () => ({
  markClaimVerificationsPaid: vi.fn().mockResolvedValue(0),
}));

vi.mock('@/lib/acquisition/artist-offer-funnel.server', () => ({
  recordArtistOfferStage: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/waitlist/paid-admission', () => ({
  admitPaidUser: mockAdmitPaidUser,
}));

vi.mock('@/lib/email/paid-welcome', () => ({
  enqueuePaidWelcomeAfterEntitlement: mockEnqueuePaidWelcomeAfterEntitlement,
  maybeSendPaidWelcomeAfterEntitlement: vi.fn(),
}));

// Mock heavy dependencies to prevent slow module resolution timeouts
vi.mock('@/lib/db', () => ({
  db: {
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        leftJoin: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([]),
          }),
        }),
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([]),
        }),
      }),
    }),
    update: vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([]),
      }),
    }),
  },
}));

vi.mock('@/lib/db/schema/auth', () => ({
  users: { id: 'id' },
}));

vi.mock('@/lib/db/schema/profiles', () => ({
  creatorProfiles: { userId: 'userId' },
}));

vi.mock('@/lib/notifications/providers/slack', () => ({
  notifySlackUpgrade: mockNotifySlackUpgrade,
  notifySlackCancellation: mockNotifySlackCancellation,
}));

// JOV-8861: the handler graph reaches @/lib/ingestion/session through
// base-handler -> webhooks/reconciliation. The real module pulls 'server-only',
// @/lib/auth/session (the Clerk auth stack) and @/lib/db/client — a cold import
// that runs inside the CI hookTimeout (12s under the affected gate) and can
// time out in loaded shards. None of these tests exercise system-ingestion
// transactions for real, so mock the seam and keep setup imports light.
vi.mock('@/lib/ingestion/session', () => ({
  SYSTEM_INGESTION_USER: 'system_ingestion',
  withSystemIngestionSession: vi.fn(
    async (operation: (tx: unknown) => Promise<unknown>) => operation({})
  ),
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

/**
 * Create a webhook context for testing
 */
export function createSubscriptionContext(
  eventType:
    | 'customer.subscription.created'
    | 'customer.subscription.updated'
    | 'customer.subscription.deleted',
  subscriptionOverrides: Partial<Stripe.Subscription> = {}
): WebhookContext {
  const baseSubscription = {
    id: `sub_${eventType.replace(/\./g, '_')}_${Date.now()}`,
    status: 'active' as const,
    customer: 'cus_123',
    metadata: { clerk_user_id: 'user_test' },
    items: { data: [{ price: { id: 'price_pro_monthly' } }] },
    ...subscriptionOverrides,
  };

  return {
    event: {
      id: `evt_${Date.now()}`,
      type: eventType,
      created: Math.floor(Date.now() / 1000),
      data: {
        object: baseSubscription as unknown as Stripe.Subscription,
      },
    } as Stripe.Event,
    stripeEventId: `evt_${Date.now()}`,
    stripeEventTimestamp: new Date(),
  };
}

/**
 * Setup default mock implementations
 */
export function setupDefaultMocks() {
  mockGetPlanFromPriceId.mockReturnValue('standard');
  mockUpdateUserBillingStatus.mockResolvedValue({
    success: true,
    appUserId: 'app_user_test',
  });
  mockInvalidateBillingCache.mockResolvedValue(undefined);
  mockAttributeLeadPaidConversionByAppUserId.mockResolvedValue(undefined);
  mockExpireReferralOnChurn.mockResolvedValue(undefined);
  mockNotifySlackUpgrade.mockResolvedValue(undefined);
  mockNotifySlackCancellation.mockResolvedValue({ status: 'sent' });
  mockAdmitPaidUser.mockResolvedValue({ admitted: true });
}

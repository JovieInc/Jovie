import { vi } from 'vitest';

const connectMocks = vi.hoisted(() => ({
  mockCaptureCriticalError: vi.fn(),
  mockConstructEvent: vi.fn(),
  mockDbUpdate: vi.fn(),
  mockLoggerWarn: vi.fn(),
}));

export const mockCaptureCriticalError = connectMocks.mockCaptureCriticalError;
export const mockConstructEvent = connectMocks.mockConstructEvent;
export const mockDbUpdate = connectMocks.mockDbUpdate;
export const mockLoggerWarn = connectMocks.mockLoggerWarn;

vi.mock('drizzle-orm', async importOriginal => {
  const actual = await importOriginal<typeof import('drizzle-orm')>();
  return {
    ...actual,
    and: vi.fn((...conditions: unknown[]) => ({ type: 'and', conditions })),
    eq: vi.fn((...conditions: unknown[]) => ({ type: 'eq', conditions })),
    isNull: vi.fn((column: unknown) => ({ type: 'isNull', column })),
    lt: vi.fn((...conditions: unknown[]) => ({ type: 'lt', conditions })),
    or: vi.fn((...conditions: unknown[]) => ({ type: 'or', conditions })),
  };
});

vi.mock('@/lib/env-server', () => ({
  env: {
    STRIPE_CONNECT_WEBHOOK_SECRET: 'whsec_connect',
  },
}));

vi.mock('@/lib/db', () => ({
  db: {
    update: mockDbUpdate,
  },
}));

vi.mock('@/lib/db/schema/profiles', () => ({
  creatorProfiles: {
    id: 'id',
    stripeAccountId: 'stripe_account_id',
    stripeChargesEnabled: 'stripe_charges_enabled',
    stripePayoutsEnabled: 'stripe_payouts_enabled',
    stripeDetailsSubmitted: 'stripe_details_submitted',
    stripeOnboardingComplete: 'stripe_onboarding_complete',
    stripePayoutEmail: 'stripe_payout_email',
    stripeConnectLastSyncedAt: 'stripe_connect_last_synced_at',
    stripeConnectLastEventAt: 'stripe_connect_last_event_at',
    updatedAt: 'updated_at',
  },
}));

vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: mockCaptureCriticalError,
}));

vi.mock('@/lib/stripe/client', () => ({
  stripe: {
    webhooks: {
      constructEvent: mockConstructEvent,
    },
  },
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: {
    warn: mockLoggerWarn,
  },
}));

vi.mock('@/lib/stripe/webhooks/ingress', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@/lib/stripe/webhooks/ingress')>();
  return {
    ...actual,
    beginStripeWebhookLedger: vi.fn().mockResolvedValue({
      status: 'ready',
      webhookRecordId: 'wh-1',
      leaseStartedAt: new Date('2026-01-01T00:00:00.000Z'),
      inserted: true,
    }),
    finalizeStripeWebhookEventRecord: vi.fn().mockResolvedValue(undefined),
    shortCircuitStripeEventReplayIfSeen: vi.fn().mockResolvedValue(null),
    markStripeEventReplayProcessed: vi.fn().mockResolvedValue(undefined),
    runStripeWebhookHandler: async (_route: string, fn: () => Promise<void>) =>
      fn(),
    readBoundedStripeWebhookBody: async (req: Request) => req.text(),
  };
});

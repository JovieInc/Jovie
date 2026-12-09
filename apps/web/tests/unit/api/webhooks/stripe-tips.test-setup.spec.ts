import { vi } from 'vitest';

const tipsMocks = vi.hoisted(() => ({
  mockCaptureCriticalError: vi.fn(),
  mockProcessTipCompleted: vi.fn().mockResolvedValue({
    audienceUpserted: true,
    emailSent: true,
    errors: [],
  }),
  mockDbInsert: vi.fn(),
  mockDbSelect: vi.fn(),
  mockDbUpdate: vi.fn(),
  mockLoggerWarn: vi.fn(),
  mockMarkNeedsReconciliation: vi.fn(),
  mockEnv: {
    STRIPE_WEBHOOK_SECRET_TIPS: 'whsec_tips' as string | undefined,
  },
  mockFinalizeStripeWebhook: vi.fn().mockResolvedValue(undefined),
  mockBeginStripeWebhookLedger: vi.fn().mockResolvedValue({
    status: 'ready',
    webhookRecordId: 'wh-1',
    leaseStartedAt: new Date('2026-01-01T00:00:00.000Z'),
    inserted: true,
  }),
}));

export const mockCaptureCriticalError = tipsMocks.mockCaptureCriticalError;
export const mockProcessTipCompleted = tipsMocks.mockProcessTipCompleted;
export const mockDbInsert = tipsMocks.mockDbInsert;
export const mockDbSelect = tipsMocks.mockDbSelect;
export const mockDbUpdate = tipsMocks.mockDbUpdate;
export const mockLoggerWarn = tipsMocks.mockLoggerWarn;
export const mockMarkNeedsReconciliation =
  tipsMocks.mockMarkNeedsReconciliation;
export const mockEnv = tipsMocks.mockEnv;
export const mockFinalizeStripeWebhook = tipsMocks.mockFinalizeStripeWebhook;
export const mockBeginStripeWebhookLedger =
  tipsMocks.mockBeginStripeWebhookLedger;

vi.mock('@/lib/env-server', () => ({
  env: mockEnv,
}));

vi.mock('@/lib/db', () => {
  const chainable = {
    values: vi.fn().mockReturnThis(),
    onConflictDoNothing: vi.fn().mockReturnThis(),
    returning: vi.fn().mockResolvedValue([{ id: 'tip-123' }]),
    set: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue([{ id: 'profile-123' }]),
  };
  return {
    db: {
      insert: mockDbInsert.mockReturnValue(chainable),
      select: mockDbSelect.mockReturnValue(chainable),
      update: mockDbUpdate.mockReturnValue(chainable),
    },
  };
});

vi.mock('@/lib/db/schema/analytics', () => ({
  tips: { paymentIntentId: 'payment_intent_id' },
}));

vi.mock('@/lib/db/schema/profiles', () => ({
  creatorProfiles: { usernameNormalized: 'username_normalized', id: 'id' },
}));

vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: mockCaptureCriticalError,
}));

vi.mock('@/lib/stripe/webhooks/reconciliation', async importOriginal => ({
  ...(await importOriginal<
    typeof import('@/lib/stripe/webhooks/reconciliation')
  >()),
  markStripeEventNeedsReconciliation: mockMarkNeedsReconciliation,
}));

vi.mock('@/lib/services/tips/process-tip-completed', () => ({
  processTipCompleted: mockProcessTipCompleted,
}));

vi.mock('@/lib/stripe/client', () => ({
  stripe: {
    webhooks: {
      constructEvent: vi.fn(),
    },
  },
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: {
    error: vi.fn(),
    info: vi.fn(),
    warn: mockLoggerWarn,
  },
}));

vi.mock('@/lib/stripe/webhooks/ingress', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@/lib/stripe/webhooks/ingress')>();
  return {
    ...actual,
    beginStripeWebhookLedger: (...args: unknown[]) =>
      mockBeginStripeWebhookLedger(...args),
    finalizeStripeWebhookEventRecord: (...args: unknown[]) =>
      mockFinalizeStripeWebhook(...args),
    shortCircuitStripeEventReplayIfSeen: vi.fn().mockResolvedValue(null),
    markStripeEventReplayProcessed: vi.fn().mockResolvedValue(undefined),
    runStripeWebhookHandler: async (_route: string, fn: () => Promise<void>) =>
      fn(),
    readBoundedStripeWebhookBody: async (req: Request) => req.text(),
  };
});

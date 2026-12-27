import { vi } from 'vitest';

// Cron route tests must never query Stripe for paid invoices.
vi.mock('@/lib/email/subscription-receipt', () => ({
  auditSubscriptionReceipts: async () => ({ reported: 0 }),
}));

import { vi } from 'vitest';

// Isolate outbound mail jobs in both frequent cron orchestration suites.
vi.mock('@/lib/email/subscription-receipt', () => ({
  auditSubscriptionReceipts: async () => ({}),
}));
vi.mock('@/lib/email/lifecycle/events', () => ({
  runLifecycle: async () => ({ sent: 0 }),
}));

vi.mock('@/lib/founder-welcome/server', () => ({
  founderWelcomeJob: vi.fn(async () => ({ filed: 0 })),
}));

import { vi } from 'vitest';

// Keep successful live invoice fixtures away from mail and conversion writes.
const { mockReceipt, mockRecordTrialConversion } = vi.hoisted(() => ({
  mockReceipt: vi.fn(async () => {}),
  mockRecordTrialConversion: vi.fn(async () => {}),
}));
vi.mock('@/lib/email/subscription-receipt', () => ({
  sendSubscriptionReceipt: mockReceipt,
}));
vi.mock('@/lib/billing/subscription-conversion.server', () => ({
  recordTrialConversion: mockRecordTrialConversion,
}));

export { mockReceipt, mockRecordTrialConversion };

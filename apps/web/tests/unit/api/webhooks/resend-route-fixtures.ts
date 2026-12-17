import { createHmac } from 'node:crypto';
import { vi } from 'vitest';

const mockHeaders = vi.hoisted(() => vi.fn());
const mockCaptureCriticalError = vi.hoisted(() => vi.fn());
const mockInsert = vi.hoisted(() => vi.fn());
const mockSelect = vi.hoisted(() => vi.fn());
const mockUpdate = vi.hoisted(() => vi.fn());
const mockStopEnrollmentsForEmail = vi.hoisted(() => vi.fn());
const mockGetCreatorByMessageId = vi.hoisted(() => vi.fn());
const mockRecordBounce = vi.hoisted(() => vi.fn());
const mockRecordComplaint = vi.hoisted(() => vi.fn());
const mockRecordDelivery = vi.hoisted(() => vi.fn());
const mockAddSuppression = vi.hoisted(() => vi.fn());
const mockLogDelivery = vi.hoisted(() => vi.fn());
const mockLoggerInfo = vi.hoisted(() => vi.fn());
const mockLoggerWarn = vi.hoisted(() => vi.fn());
const mockLoggerError = vi.hoisted(() => vi.fn());
const mockResendSecret = vi.hoisted(
  () => `whsec_${Buffer.from('resend-webhook-test-secret').toString('base64')}`
);
const mockWebhookConfig = vi.hoisted(() => ({ RESEND_WEBHOOK_SECRET: '' }));

vi.mock('next/headers', () => ({
  headers: mockHeaders,
}));

vi.mock('@/lib/env-server', () => ({
  env: mockWebhookConfig,
}));

vi.mock('@/lib/db', () => ({
  db: {
    insert: mockInsert,
    select: mockSelect,
    update: mockUpdate,
  },
}));

vi.mock('@/lib/db/schema/suppression', () => ({
  webhookEvents: {
    error: 'error',
    eventId: 'event_id',
    id: 'id',
    processed: 'processed',
    processedAt: 'processed_at',
    provider: 'provider',
  },
}));

vi.mock('@/lib/email/campaigns/enrollment', () => ({
  stopEnrollmentsForEmail: mockStopEnrollmentsForEmail,
}));

vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: mockCaptureCriticalError,
}));

vi.mock('@/lib/notifications/reputation', () => ({
  getCreatorByMessageId: mockGetCreatorByMessageId,
  recordBounce: mockRecordBounce,
  recordComplaint: mockRecordComplaint,
  recordDelivery: mockRecordDelivery,
}));

vi.mock('@/lib/notifications/suppression', () => ({
  addSuppression: mockAddSuppression,
  logDelivery: mockLogDelivery,
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: {
    warn: mockLoggerWarn,
    info: mockLoggerInfo,
    error: mockLoggerError,
  },
}));

function signPayload(
  body: string,
  timestamp: number,
  eventId = 'evt_resend_123'
): string {
  const secretBytes = Buffer.from(mockResendSecret.slice(6), 'base64');
  const signature = createHmac('sha256', secretBytes)
    .update(`${eventId}.${timestamp}.${body}`)
    .digest('base64');
  return `v1,${signature}`;
}

function createSignedHeaders(body: string, eventId = 'evt_resend_123') {
  const timestamp = Math.floor(Date.now() / 1000);
  return new Headers({
    'svix-id': eventId,
    'svix-timestamp': String(timestamp),
    'svix-signature': signPayload(body, timestamp, eventId),
  });
}

function createDbChain<T>(terminal: T) {
  return {
    values: vi.fn().mockReturnThis(),
    onConflictDoNothing: vi.fn().mockResolvedValue(undefined),
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue(terminal),
    returning: vi.fn().mockResolvedValue(terminal),
    set: vi.fn().mockReturnThis(),
  };
}

function mockDatabase({
  processed = false,
  processedAfterClaim = processed,
  claimAcquired = true,
  completionOwned = true,
}: {
  processed?: boolean;
  processedAfterClaim?: boolean;
  claimAcquired?: boolean;
  completionOwned?: boolean;
} = {}) {
  const insertChain = createDbChain(undefined);
  const selectChain = createDbChain([{ id: 'webhook_1', processed }]);
  selectChain.limit.mockResolvedValueOnce([{ id: 'webhook_1', processed }]);
  selectChain.limit.mockResolvedValue([
    { id: 'webhook_1', processed: processedAfterClaim },
  ]);
  const updateChain = createDbChain(undefined);
  updateChain.returning
    .mockResolvedValueOnce(claimAcquired ? [{ id: 'webhook_1' }] : [])
    .mockResolvedValueOnce(completionOwned ? [{ id: 'webhook_1' }] : []);

  mockInsert.mockReturnValue(insertChain);
  mockSelect.mockReturnValue(selectChain);
  mockUpdate.mockReturnValue(updateChain);

  return { insertChain, selectChain, updateChain };
}

function setCalls(updateChain: ReturnType<typeof mockDatabase>['updateChain']) {
  return updateChain.set.mock.calls.map(
    call => call[0] as Record<string, unknown>
  );
}

function baseEvent(overrides: Record<string, unknown> = {}) {
  return {
    type: 'email.delivered',
    created_at: '2026-05-24T00:00:00.000Z',
    data: {
      email_id: 'email_123',
      from: 'artist@example.com',
      to: ['fan@example.com'],
      subject: 'Release update',
      created_at: '2026-05-24T00:00:00.000Z',
    },
    ...overrides,
  };
}

function resetResendFixtures() {
  vi.clearAllMocks();
  vi.resetModules();
  mockWebhookConfig.RESEND_WEBHOOK_SECRET = mockResendSecret;
  mockDatabase();
  mockGetCreatorByMessageId.mockResolvedValue(null);
  mockRecordBounce.mockResolvedValue({
    statusChanged: false,
    metrics: { bounceRate: 0 },
  });
  mockRecordComplaint.mockResolvedValue({
    statusChanged: false,
    metrics: { complaintRate: 0 },
  });
  mockRecordDelivery.mockResolvedValue(undefined);
  mockAddSuppression.mockResolvedValue({
    success: true,
    alreadyExists: false,
  });
  mockLogDelivery.mockResolvedValue(undefined);
  mockStopEnrollmentsForEmail.mockResolvedValue(undefined);
}

export {
  baseEvent,
  createSignedHeaders,
  mockAddSuppression,
  mockCaptureCriticalError,
  mockDatabase,
  mockGetCreatorByMessageId,
  mockHeaders,
  mockInsert,
  mockLogDelivery,
  mockLoggerError,
  mockLoggerInfo,
  mockLoggerWarn,
  mockRecordBounce,
  mockRecordComplaint,
  mockRecordDelivery,
  mockResendSecret,
  mockSelect,
  mockStopEnrollmentsForEmail,
  mockUpdate,
  mockWebhookConfig,
  resetResendFixtures,
  setCalls,
  signPayload,
};

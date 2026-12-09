import { createHmac } from 'node:crypto';
import { vi } from 'vitest';

const mockCaptureCriticalError = vi.hoisted(() => vi.fn());
const mockServerFetch = vi.hoisted(() => vi.fn());
const mockAcquireRecentDispatch = vi.hoisted(() => vi.fn());
const mockClearRecentDispatch = vi.hoisted(() => vi.fn());
const mockScheduleLinearIssueSnapshotRefresh = vi.hoisted(() => vi.fn());
const mockLoggerError = vi.hoisted(() => vi.fn());
const mockLoggerWarn = vi.hoisted(() => vi.fn());
const mockLoggerInfo = vi.hoisted(() => vi.fn());

const mockEnv = vi.hoisted(() => ({
  LINEAR_WEBHOOK_SECRET: 'linear-secret',
  GH_DISPATCH_TOKEN: 'gh-token',
  LINEAR_API_KEY: 'linear-read-key' as string | undefined,
}));

vi.mock('@/lib/env-server', () => ({ env: mockEnv }));
vi.mock('@/lib/ovie/linear-issue-snapshot.server', () => ({
  isLinearIssueSnapshotRefreshCandidate: (payload: {
    type?: string;
    data?: { team?: { key?: string } };
  }) =>
    payload.type === 'Issue' &&
    (!payload.data?.team?.key || payload.data.team.key === 'JOV'),
  scheduleLinearIssueSnapshotRefresh: mockScheduleLinearIssueSnapshotRefresh,
}));
vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: mockCaptureCriticalError,
}));
vi.mock('@/lib/http/server-fetch', async () => {
  const actual = await vi.importActual<
    typeof import('@/lib/http/server-fetch')
  >('@/lib/http/server-fetch');
  return {
    ...actual,
    serverFetch: mockServerFetch,
  };
});
vi.mock('@/lib/utils/logger', () => ({
  logger: {
    error: mockLoggerError,
    warn: mockLoggerWarn,
    info: mockLoggerInfo,
  },
}));

vi.mock('@/lib/webhooks/recent-dispatch', () => ({
  acquireRecentDispatch: mockAcquireRecentDispatch,
  clearRecentDispatch: mockClearRecentDispatch,
}));

function sign(body: string): string {
  return createHmac('sha256', 'linear-secret').update(body).digest('hex');
}

function eventId(
  body: string,
  kind: 'plan' | 'triage-assess' | 'validation-receipt' | 'quality-gap-input'
): string {
  return `${sign(body)}:${kind}`;
}

function planReadyPayload(webhookId?: string) {
  return {
    type: 'Comment',
    action: 'create',
    createdAt: '2026-03-10T00:00:00.000Z',
    webhookId,
    data: {
      id: 'comment_123',
      body: 'coderabbit-plan-ready verify_required=true',
      user: { name: 'CodeRabbit' },
      issue: {
        id: 'issue_123',
        identifier: 'JOV-123',
        updatedAt: '2026-03-10T00:00:01.000Z',
        state: { name: 'Todo' },
        team: { key: 'JOV' },
      },
    },
  };
}

export {
  eventId,
  mockAcquireRecentDispatch,
  mockCaptureCriticalError,
  mockClearRecentDispatch,
  mockEnv,
  mockLoggerError,
  mockLoggerInfo,
  mockLoggerWarn,
  mockScheduleLinearIssueSnapshotRefresh,
  mockServerFetch,
  planReadyPayload,
  sign,
};

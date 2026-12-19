import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockEnv, mockGetHookByToken, mockResumeHook, mockCapture } = vi.hoisted(
  () => ({
    mockEnv: {
      REASONING_JOB_WORKFLOW_ENABLED: 'true' as string | undefined,
      REASONING_HOST_ACTIVITY_SECRET: 'x'.repeat(40) as string | undefined,
    },
    mockGetHookByToken: vi.fn(),
    mockResumeHook: vi.fn(),
    mockCapture: vi.fn(),
  })
);

const { FakeHookNotFoundError } = vi.hoisted(() => {
  class FakeHookNotFoundError extends Error {
    static is(error: unknown): boolean {
      return error instanceof FakeHookNotFoundError;
    }
  }
  return { FakeHookNotFoundError };
});

vi.mock('server-only', () => ({}));
vi.mock('@/lib/env-server', () => ({ env: mockEnv }));
vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: mockCapture,
  captureError: mockCapture,
}));
vi.mock('workflow/api', () => ({
  getHookByToken: mockGetHookByToken,
  resumeHook: mockResumeHook,
  start: vi.fn(),
}));
vi.mock('workflow/errors', () => ({
  HookNotFoundError: FakeHookNotFoundError,
  HookConflictError: { is: () => false },
}));
vi.mock('@/workflows/reasoning-job', () => ({ reasoningJobWorkflow: vi.fn() }));

import { GET, POST } from '@/app/api/internal/reasoning-jobs/activity/route';
import { signHostActivity } from '@/lib/reasoning-jobs/host-activity.server';

const TOKEN = 'reasoning:4f0c6c1e-9b0a-4d8e-a1a1-1b2c3d4e5f60:wrun_1:propose:1';
const URL_BASE = 'https://jov.ie/api/internal/reasoning-jobs/activity';

function headers(payload: string, at = Date.now()) {
  const timestamp = String(at);
  return {
    'x-jovie-timestamp': timestamp,
    'x-jovie-signature-256': signHostActivity(
      timestamp,
      payload,
      'x'.repeat(40)
    ),
  };
}

function post(body: string, init: Record<string, string> = headers(body)) {
  return new NextRequest(URL_BASE, { method: 'POST', body, headers: init });
}

describe('reasoning host activity route', () => {
  afterEach(() => vi.useRealTimers());

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['Date'],
      now: new Date('2026-12-18T12:00:00Z'),
    });
    vi.clearAllMocks();
    mockEnv.REASONING_JOB_WORKFLOW_ENABLED = 'true';
    mockEnv.REASONING_HOST_ACTIVITY_SECRET = 'x'.repeat(40);
  });

  it('serves the parked activity input for a signed token read', async () => {
    mockGetHookByToken.mockResolvedValueOnce({
      runId: 'wrun_1',
      metadata: Promise.resolve({ kind: 'propose', input: { context: 'c' } }),
    });
    const response = await GET(
      new NextRequest(`${URL_BASE}?token=${encodeURIComponent(TOKEN)}`, {
        headers: headers(TOKEN),
      })
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      runId: 'wrun_1',
      activity: { kind: 'propose', input: { context: 'c' } },
    });
  });

  it('resumes the workflow with a signed result', async () => {
    mockResumeHook.mockResolvedValueOnce({ runId: 'wrun_1' });
    const body = JSON.stringify({
      token: TOKEN,
      result: { ok: true, model: 'glm', output: { ranking: [] } },
    });
    const response = await POST(post(body));
    expect(response.status).toBe(200);
    expect(mockResumeHook).toHaveBeenCalledWith(TOKEN, {
      ok: true,
      model: 'glm',
      output: { ranking: [] },
    });
  });

  it('fails closed on missing config, bad or stale signatures, and bad payloads', async () => {
    const body = JSON.stringify({ token: TOKEN, result: { ok: false } });
    mockEnv.REASONING_JOB_WORKFLOW_ENABLED = undefined;
    expect((await POST(post(body))).status).toBe(503);
    mockEnv.REASONING_JOB_WORKFLOW_ENABLED = 'true';
    expect(
      (
        await POST(
          post(body, {
            ...headers(body),
            'x-jovie-signature-256': `sha256=${'0'.repeat(64)}`,
          })
        )
      ).status
    ).toBe(401);
    expect(
      (await POST(post(body, headers(body, Date.now() - 10 * 60 * 1000))))
        .status
    ).toBe(401);
    const bad = JSON.stringify({
      token: 'reasoning:nope',
      result: { ok: true },
    });
    expect((await POST(post(bad))).status).toBe(400);
    expect(mockResumeHook).not.toHaveBeenCalled();
  });

  it('answers 404 once the hook is gone so a replay resumes nothing', async () => {
    mockResumeHook.mockRejectedValueOnce(new FakeHookNotFoundError('gone'));
    const body = JSON.stringify({ token: TOKEN, result: { ok: true } });
    expect((await POST(post(body))).status).toBe(404);
    expect(mockCapture).not.toHaveBeenCalled();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({
  LINEAR_API_KEY: 'lin_test' as string | undefined,
}));

const redis = vi.hoisted(() => ({
  get: vi.fn(),
  set: vi.fn(),
  del: vi.fn(),
  connected: false,
}));
const captureWarning = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));
vi.mock('@/lib/redis', () => ({
  getRedis: () => (redis.connected ? redis : null),
}));
vi.mock('@/lib/error-tracking', () => ({ captureWarning }));
vi.mock('@/lib/env-server', () => ({ env }));
vi.mock('@/lib/utils/logger', () => ({ logger: { warn: vi.fn() } }));

import {
  COHORT_LEARNING_LABEL,
  countOpenCohortLearnings,
  LEARNINGS_FALLBACK_MAX_AGE_MS,
} from '@/lib/waitlist/cohort-learnings';

const fetchMock = vi.fn();

function linearResponse(body: unknown, ok = true) {
  return { ok, status: ok ? 200 : 500, json: async () => body };
}

describe('countOpenCohortLearnings', () => {
  beforeEach(() => {
    env.LINEAR_API_KEY = 'lin_test';
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('counts open issues carrying the cohort-learning label', async () => {
    fetchMock.mockResolvedValue(
      linearResponse({
        data: { issues: { nodes: [{ id: 'a' }, { id: 'b' }] } },
      })
    );

    await expect(countOpenCohortLearnings()).resolves.toBe(2);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.variables.label).toBe(COHORT_LEARNING_LABEL);
  });

  it('returns null without an API key and never calls Linear', async () => {
    env.LINEAR_API_KEY = undefined;

    await expect(countOpenCohortLearnings()).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['an HTTP error', linearResponse({}, false)],
    ['GraphQL errors', linearResponse({ errors: [{ message: 'bad' }] })],
    ['a missing issues list', linearResponse({ data: {} })],
  ])('returns null on %s', async (_label, response) => {
    fetchMock.mockResolvedValue(response);

    await expect(countOpenCohortLearnings()).resolves.toBeNull();
  });

  it('returns null when the request throws', async () => {
    fetchMock.mockRejectedValue(new Error('timeout'));

    await expect(countOpenCohortLearnings()).resolves.toBeNull();
  });
});

describe('countOpenCohortLearnings while Linear is unreadable (JOV-17805)', () => {
  const store = new Map<string, unknown>();
  const linearAnswers = (open: number) =>
    fetchMock.mockResolvedValue(
      linearResponse({
        data: {
          issues: {
            nodes: Array.from({ length: open }, (_, id) => ({ id: `${id}` })),
          },
        },
      })
    );
  const linearFails = () => fetchMock.mockRejectedValue(new Error('timeout'));

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    captureWarning.mockReset();
    store.clear();
    redis.connected = true;
    redis.get.mockImplementation(async (key: string) => store.get(key) ?? null);
    redis.set.mockImplementation(
      async (key: string, value: unknown, options?: { nx?: boolean }) => {
        if (options?.nx && store.has(key)) return null;
        store.set(key, value);
        return 'OK';
      }
    );
    redis.del.mockImplementation(async (key: string) => store.delete(key));
  });

  afterEach(() => {
    redis.connected = false;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('uses the last count for up to 24 hours, then fails closed', async () => {
    linearAnswers(2);
    await countOpenCohortLearnings();
    linearFails();

    vi.advanceTimersByTime(LEARNINGS_FALLBACK_MAX_AGE_MS - 1);
    await expect(countOpenCohortLearnings()).resolves.toBe(2);
    vi.advanceTimersByTime(1);
    await expect(countOpenCohortLearnings()).resolves.toBeNull();
  });

  it('keeps a full throttle closed during an outage', async () => {
    linearAnswers(10);
    await countOpenCohortLearnings();
    linearFails();

    await expect(countOpenCohortLearnings()).resolves.toBe(10);
  });

  it('alerts once per outage', async () => {
    linearAnswers(0);
    await countOpenCohortLearnings();
    linearFails();
    await countOpenCohortLearnings();
    await countOpenCohortLearnings();
    expect(captureWarning).toHaveBeenCalledTimes(1);

    linearAnswers(0);
    await countOpenCohortLearnings();
    linearFails();
    await countOpenCohortLearnings();
    expect(captureWarning).toHaveBeenCalledTimes(2);
  });

  it('returns null when there is no saved count or Redis is down', async () => {
    linearFails();
    await expect(countOpenCohortLearnings()).resolves.toBeNull();
    redis.get.mockRejectedValue(new Error('redis down'));
    await expect(countOpenCohortLearnings()).resolves.toBeNull();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const redisSetMock = vi.fn();
const captureMessageMock = vi.fn();
const fetchMock = vi.fn();

vi.mock('@sentry/nextjs', () => ({
  addBreadcrumb: vi.fn(),
  captureMessage: captureMessageMock,
}));

vi.mock('@/lib/cron/auth', () => ({ verifyCronRequest: () => null }));

vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));

vi.mock('@/lib/redis', () => ({ getRedis: () => ({ set: redisSetMock }) }));

vi.mock('@/lib/env-public', () => ({
  publicEnv: { NEXT_PUBLIC_PROFILE_URL: 'https://jov.ie' },
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

function isLinkCheck(init?: RequestInit): boolean {
  return new Headers(init?.headers).get('user-agent') === 'Jovie-LinkCheck/1.0';
}

function answerLinkCheckWith(status: number): void {
  fetchMock.mockImplementation(async (_url, init?: RequestInit) =>
    isLinkCheck(init)
      ? new Response('page', { status })
      : new Response('authqaprod', { status: 200 })
  );
}

async function runCanary() {
  const { NextRequest } = await import('next/server');
  const { GET } = await import('@/app/api/cron/public-profile-canary/route');
  return GET(new NextRequest('https://jov.ie/api/cron/public-profile-canary'));
}

describe('GET /api/cron/public-profile-canary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('passes when the draft link check can open our own profile', async () => {
    answerLinkCheckWith(200);

    const response = await runCanary();

    expect(response.status).toBe(200);
    const report = await response.json();
    expect(report.pass).toBe(true);
    expect(report.checks).toContainEqual(
      expect.objectContaining({ name: 'draft-link-check', ok: true })
    );
    const linkCheckUrls = fetchMock.mock.calls
      .filter(([, init]) => isLinkCheck(init))
      .map(([url]) => String(url));
    expect(linkCheckUrls).toEqual(['https://jov.ie/authqaprod']);
  });

  it('fails when our own page refuses the draft link check', async () => {
    answerLinkCheckWith(429);

    const response = await runCanary();

    expect(response.status).toBe(207);
    const report = await response.json();
    expect(report.checks.filter((check: { ok: boolean }) => !check.ok)).toEqual(
      [
        expect.objectContaining({
          name: 'draft-link-check',
          detail: 'Link check answered "unknown" for https://jov.ie/authqaprod',
        }),
      ]
    );
    expect(captureMessageMock).toHaveBeenCalledWith(
      '[canary/public-profile] FAIL — draft-link-check',
      'error'
    );
  });
});

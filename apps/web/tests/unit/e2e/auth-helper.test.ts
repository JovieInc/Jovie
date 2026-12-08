import type { Locator, Page } from '@playwright/test';
import { describe, expect, it, vi } from 'vitest';
import {
  fillControlledInputUntilEnabled,
  getAdminCredentials,
  hasTestAuthCredentials,
  resolveBypassFallbackUserId,
  setTestAuthBypassSession,
  signInUser,
  waitForAuthenticatedHealth,
} from '../../helpers/auth';
import { describeShellReadyStall } from '../../helpers/shell-ready';

describe('fillControlledInputUntilEnabled', () => {
  it('refills when hydration resets the first controlled value', async () => {
    let value = '';
    let fills = 0;
    const input = {
      fill: vi.fn(async (next: string) => {
        fills += 1;
        value = fills === 1 ? '' : next;
      }),
      inputValue: () => Promise.resolve(value),
    } as unknown as Locator;
    const submit = {
      isEnabled: () => Promise.resolve(Boolean(value)),
    } as unknown as Locator;

    await fillControlledInputUntilEnabled(
      input,
      submit,
      'artist@test.jovie.com'
    );

    expect(input.fill).toHaveBeenCalledTimes(2);
  });
});

describe('resolveBypassFallbackUserId', () => {
  it('returns the persisted UUID identity for a persona cookie fallback', () => {
    const creatorId = resolveBypassFallbackUserId('creator-ready');

    expect(creatorId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );
    expect(creatorId).not.toMatch(/^ba_dev_/);
    expect(creatorId).toBe(resolveBypassFallbackUserId('creator-ready'));
  });
});

describe('signInUser test-auth bypass navigation', () => {
  function withBypassEnv<T>(run: () => Promise<T>) {
    const originalBypass = process.env.E2E_USE_TEST_AUTH_BYPASS;
    const originalBaseUrl = process.env.BASE_URL;
    process.env.E2E_USE_TEST_AUTH_BYPASS = '1';
    delete process.env.BASE_URL;

    return run().finally(() => {
      if (originalBypass === undefined) {
        delete process.env.E2E_USE_TEST_AUTH_BYPASS;
      } else {
        process.env.E2E_USE_TEST_AUTH_BYPASS = originalBypass;
      }
      if (originalBaseUrl === undefined) {
        delete process.env.BASE_URL;
      } else {
        process.env.BASE_URL = originalBaseUrl;
      }
    });
  }

  function buildPage(enterStatus = 303) {
    const requestGet = vi.fn(
      async (
        _url: string,
        _options?: { maxRedirects?: number; timeout?: number }
      ) => ({
        status: () => enterStatus,
        text: () => Promise.resolve('enter error body'),
      })
    );
    const goto = vi.fn(
      async (_url: string, _options?: Parameters<Page['goto']>[1]) =>
        ({ status: () => 200 }) as unknown as Awaited<ReturnType<Page['goto']>>
    );
    const readyLocator = { isVisible: () => Promise.resolve(true) };
    const page = {
      request: { get: requestGet },
      goto,
      url: () => 'http://localhost:3100/app',
      waitForURL: () => Promise.resolve(),
      locator: () => ({ first: () => readyLocator }),
    } as unknown as Page;
    return { page, requestGet, goto };
  }

  it('mints the session over request API so the enter route is not gated on the cold /app compile (JOV-7559)', async () => {
    const { page, requestGet, goto } = buildPage();

    await withBypassEnv(() => signInUser(page));

    expect(requestGet).toHaveBeenCalledWith(
      'http://localhost:3100/api/dev/test-auth/enter?persona=creator&redirect=/app&session=better-auth',
      expect.objectContaining({
        maxRedirects: 0,
        timeout: expect.any(Number),
      })
    );
    const { timeout } = requestGet.mock.calls[0][1] ?? {};
    expect(timeout).toBeGreaterThan(45_000);
    expect(goto).toHaveBeenCalledWith(
      'http://localhost:3100/app',
      expect.objectContaining({ timeout: expect.any(Number) })
    );
  });

  it('fails closed when the enter route does not 303', async () => {
    const { page, goto } = buildPage(404);

    await expect(withBypassEnv(() => signInUser(page))).rejects.toMatchObject({
      code: 'CLERK_SETUP_FAILED',
    });
    expect(goto).not.toHaveBeenCalled();
  });
});

describe('setTestAuthBypassSession', () => {
  it('provisions a persisted actor instead of writing a synthetic user ID cookie', async () => {
    const post = vi.fn().mockResolvedValue({
      ok: () => true,
      status: () => 200,
      json: () =>
        Promise.resolve({ success: true, userId: 'ba_dev_creator-ready' }),
    });
    const addCookies = vi.fn();
    const page = {
      request: { post },
      context: () => ({ addCookies }),
    } as unknown as Page;

    await setTestAuthBypassSession(page, 'creator-ready', 'user_test');

    expect(post).toHaveBeenCalledWith(
      'http://localhost:3100/api/dev/test-auth/session',
      { data: { persona: 'creator-ready' } }
    );
    expect(addCookies).not.toHaveBeenCalled();
  });

  it('asks the server to validate an existing Better Auth user ID', async () => {
    const post = vi.fn().mockResolvedValue({
      ok: () => true,
      status: () => 200,
      json: () => Promise.resolve({ success: true, userId: 'ba-real-user' }),
    });
    const page = { request: { post } } as unknown as Page;

    await setTestAuthBypassSession(page, null, 'ba-real-user');

    expect(post).toHaveBeenCalledWith(
      'http://localhost:3100/api/dev/test-auth/session',
      { data: { persona: 'creator', existingUserId: 'ba-real-user' } }
    );
  });

  it('ignores legacy scenario labels when callers omit a persona', async () => {
    const post = vi.fn().mockResolvedValue({
      ok: () => true,
      status: () => 200,
      json: () => Promise.resolve({ success: true, userId: 'ba_dev_creator' }),
    });
    const page = { request: { post } } as unknown as Page;

    await setTestAuthBypassSession(page, null, 'e2e-chat-timeline');

    expect(post).toHaveBeenCalledWith(
      'http://localhost:3100/api/dev/test-auth/session',
      { data: { persona: 'creator' } }
    );
  });

  it('fails closed when the server rejects an unknown existing user ID', async () => {
    const post = vi.fn().mockResolvedValue({
      ok: () => false,
      status: () => 404,
      json: () =>
        Promise.resolve({
          success: false,
          error: 'Unknown Better Auth test user',
        }),
    });
    const page = { request: { post } } as unknown as Page;

    await expect(
      setTestAuthBypassSession(page, null, 'unknown-real-user')
    ).rejects.toMatchObject({ code: 'CLERK_SETUP_FAILED' });
  });

  // JOV-12753: a transient keep-alive reset against the standalone server
  // must retry instead of writing a Playwright error-context artifact whose
  // call log embeds the live session cookie (the artifact guard then blocks
  // it as credential-text and fails the lane).
  it('retries a transient connection reset and succeeds on a later attempt', async () => {
    const connectionReset = Object.assign(
      new Error('apiRequestContext.post: read ECONNRESET'),
      { code: 'ECONNRESET' }
    );
    const post = vi
      .fn()
      .mockRejectedValueOnce(connectionReset)
      .mockResolvedValueOnce({
        ok: () => true,
        status: () => 200,
        json: () =>
          Promise.resolve({ success: true, userId: 'ba_dev_creator-ready' }),
      });
    const page = { request: { post } } as unknown as Page;

    await setTestAuthBypassSession(page, 'creator-ready');

    expect(post).toHaveBeenCalledTimes(2);
  });

  it('still fails closed after exhausting the connection-error retries', async () => {
    const connectionReset = Object.assign(
      new Error('apiRequestContext.post: read ECONNRESET'),
      { code: 'ECONNRESET' }
    );
    const post = vi.fn().mockRejectedValue(connectionReset);
    const page = { request: { post } } as unknown as Page;

    await expect(
      setTestAuthBypassSession(page, 'creator-ready')
    ).rejects.toThrow('ECONNRESET');
    expect(post).toHaveBeenCalledTimes(3);
  });

  it('does not retry an HTTP error status — the first response fails closed', async () => {
    const post = vi.fn().mockResolvedValue({
      ok: () => false,
      status: () => 404,
      json: () =>
        Promise.resolve({
          success: false,
          error: 'Unknown Better Auth test user',
        }),
    });
    const page = { request: { post } } as unknown as Page;

    await expect(
      setTestAuthBypassSession(page, null, 'unknown-real-user')
    ).rejects.toMatchObject({ code: 'CLERK_SETUP_FAILED' });
    expect(post).toHaveBeenCalledTimes(1);
  });
});

describe('waitForAuthenticatedHealth', () => {
  function buildHealthPage(payload: unknown, ok = true) {
    const requestGet = vi.fn(async () => ({
      ok: () => ok,
      status: () => (ok ? 200 : 500),
      json: () => Promise.resolve(payload),
    }));
    const page = { request: { get: requestGet } } as unknown as Page;
    return { page, requestGet };
  }

  it('accepts a null expected user id for persona sessions (JOV-7559)', async () => {
    const { page, requestGet } = buildHealthPage({
      active: true,
      userId: 'ba_dev_creator-ready',
    });

    await waitForAuthenticatedHealth(page, null, { timeout: 5_000 });

    expect(requestGet).toHaveBeenCalledWith(
      'http://localhost:3100/api/dev/test-auth/session',
      expect.objectContaining({
        headers: expect.objectContaining({ 'x-test-mode': 'bypass-auth' }),
      })
    );
  });

  it('verifies the persisted identity without sending bypass headers', async () => {
    const userId = 'persisted-better-auth-user';
    const { page, requestGet } = buildHealthPage({ active: true, userId });

    await waitForAuthenticatedHealth(page, userId, { cookieOnly: true });

    expect(requestGet).toHaveBeenCalledWith(
      'http://localhost:3100/api/dev/test-auth/session',
      expect.objectContaining({ headers: {} })
    );
  });

  it('rejects while the session belongs to a different user', async () => {
    const { page } = buildHealthPage({ active: true, userId: 'other-user' });

    await expect(
      waitForAuthenticatedHealth(page, 'expected-user', { timeout: 3_000 })
    ).rejects.toThrow();
  });
});

describe('describeShellReadyStall', () => {
  function buildStalledPage(attributes: Record<string, string | null>) {
    const visibleLocator = { isVisible: () => Promise.resolve(false) };
    const boundary = {
      getAttribute: vi.fn(async (name: string) => attributes[name] ?? null),
    };
    const page = {
      url: () => 'http://localhost:3100/start',
      locator: vi.fn((selector: string) => ({
        first: () =>
          selector.includes('onboarding-session-boundary')
            ? boundary
            : visibleLocator,
        innerText: () => Promise.reject(new Error('no body')),
      })),
    } as unknown as Page;
    return { page, boundary };
  }

  it('names the stuck restore boundary state for the nightly annotation', async () => {
    const { page, boundary } = buildStalledPage({
      'data-restore-state': 'failed',
      'data-restore-error': 'status:503',
      'data-auth-state': 'signed-in',
    });
    const main = {
      isVisible: () => Promise.resolve(false),
    } as unknown as Locator;
    const composer = {
      isVisible: () => Promise.resolve(false),
    } as unknown as Locator;

    const detail = await describeShellReadyStall(page, main, composer);

    expect(detail).toContain('url=http://localhost:3100/start');
    expect(detail).toContain('main=false');
    expect(detail).toContain('composer=false');
    expect(detail).toContain('boundary-restore-state=failed');
    expect(detail).toContain('boundary-restore-error=status:503');
    expect(detail).toContain('boundary-auth-state=signed-in');
    expect(boundary.getAttribute).toHaveBeenCalledWith('data-restore-state');
    expect(boundary.getAttribute).toHaveBeenCalledWith('data-restore-error');
    expect(boundary.getAttribute).toHaveBeenCalledWith('data-auth-state');
  });

  it('reports an absent boundary instead of throwing when the landing never mounted it', async () => {
    const { page } = buildStalledPage({});

    const detail = await describeShellReadyStall(
      page,
      { isVisible: () => Promise.resolve(true) } as unknown as Locator,
      { isVisible: () => Promise.resolve(false) } as unknown as Locator
    );

    expect(detail).toContain('main=true');
    expect(detail).toContain('boundary-restore-state=absent');
    expect(detail).toContain('boundary-restore-error=absent');
    expect(detail).toContain('boundary-auth-state=absent');
  });
});

describe('credential-free Better Auth identities (JOV-17062)', () => {
  it('uses the canonical non-secret admin identity', () => {
    expect(getAdminCredentials()).toEqual({
      username: 'browse-admin+clerk_test@jov.ie',
      password: '',
    });
  });
  it('fails visibly when the test-auth bypass is disabled', async () => {
    const original = process.env.E2E_USE_TEST_AUTH_BYPASS;
    delete process.env.E2E_USE_TEST_AUTH_BYPASS;
    try {
      expect(hasTestAuthCredentials()).toBe(false);
      await expect(signInUser({} as Page)).rejects.toMatchObject({
        code: 'MISSING_CREDENTIALS',
      });
    } finally {
      if (original === undefined) delete process.env.E2E_USE_TEST_AUTH_BYPASS;
      else process.env.E2E_USE_TEST_AUTH_BYPASS = original;
    }
  });
});

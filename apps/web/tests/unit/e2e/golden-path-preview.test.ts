// @vitest-environment node
import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Page, Route } from '@playwright/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PASSAGE_TOKEN_HEADER,
  verifyPassageToken,
} from '@/lib/synthetic/passage-token';
import {
  freshGoldenPathEmail,
  isPreviewCertification,
  observeSetupStarts,
  prepareGoldenPathEmailOtp,
  preparePreviewLanding,
  preparePreviewOnboarding,
} from '@/tests/e2e/helpers/golden-path-preview';
import type {
  BetterAuthEmailOtpOptions,
  BetterAuthEmailOtpPreparation,
} from '@/tests/helpers/auth';

const mocks = vi.hoisted(() => ({
  prepare:
    vi.fn<
      (
        page: Page,
        options: BetterAuthEmailOtpOptions
      ) => Promise<BetterAuthEmailOtpPreparation>
    >(),
  otp: vi.fn(),
  prime: vi.fn(),
  sensitive: vi.fn(),
}));

vi.mock('@/tests/helpers/auth', () => ({
  prepareBetterAuthEmailOtp: mocks.prepare,
}));
vi.mock('@/tests/helpers/vercel-preview', async importOriginal => ({
  ...(await importOriginal<typeof import('@/tests/helpers/vercel-preview')>()),
  primeVercelBypassCookie: mocks.prime,
  recordPlaywrightSensitiveValues: mocks.sensitive,
}));
vi.mock('@/lib/synthetic/production-auth-otp', async importOriginal => ({
  ...(await importOriginal<
    typeof import('@/lib/synthetic/production-auth-otp')
  >()),
  waitForProductionAuthOtp: mocks.otp,
}));
vi.mock('node:crypto', async importOriginal => ({
  ...(await importOriginal<typeof import('node:crypto')>()),
  randomUUID: () => '11111111-2222-4333-8444-555555555555',
  randomBytes: (size: number) => Buffer.alloc(size, 7),
}));

const ORIGIN = 'https://jovie-abc123xyz-jovie.vercel.app';
const EMAIL = 'browse-ready+synthetic-prodcert-fresh123@jov.ie';
const NOW = 1_800_000_000_000;
const KEY = Buffer.alloc(32, 5);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  for (const [name, value] of Object.entries({
    GOLDEN_PATH_PREVIEW_CERTIFICATION: '1',
    BASE_URL: ORIGIN,
    PLAYWRIGHT_TEST_BASE_URL: ORIGIN,
    EXPECTED_VERCEL_DEPLOYMENT_ORIGIN: ORIGIN,
    EXPECTED_VERCEL_ENVIRONMENT: 'preview',
    EXPECTED_COMMIT_SHA: 'a'.repeat(40),
    DATABASE_URL: 'postgresql://isolated.db.invalid/jovie',
    PROD_DATABASE_HOST: 'production.db.invalid',
    PROD_DATABASE_HOSTS: '',
    SYNTHETIC_PASSAGE_KEY: KEY.toString('base64url'),
    GITHUB_RUN_ID: '123456789',
    GITHUB_RUN_ATTEMPT: '2',
  })) {
    vi.stubEnv(name, value);
  }
  mocks.prime.mockResolvedValue(true);
  mocks.otp.mockResolvedValue('654321');
  mocks.prepare.mockResolvedValue({
    submit: async () => ({ betterAuthUserId: 'real-ba-user' }),
    dispose: async () => undefined,
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

function pageAt(url = `${ORIGIN}/signin`): Page {
  return { url: () => url } as unknown as Page;
}

function preparedOptions(): BetterAuthEmailOtpOptions {
  const options = mocks.prepare.mock.calls[0]?.[1];
  if (!options) throw new Error('The rendered auth flow was not prepared');
  return options;
}

describe('Golden Path deployed Preview auth', () => {
  it('uses the real scoped OTP reader with the requested freshness boundary', async () => {
    const page = pageAt();
    const beforeResponseFulfill = vi.fn();
    await prepareGoldenPathEmailOtp(page, {
      email: EMAIL,
      entryPath: '/signin?redirect_url=%2Fstart',
      beforeResponseFulfill,
    });
    const options = preparedOptions();
    expect(options.beforeResponseFulfill).toBe(beforeResponseFulfill);
    expect(mocks.prime).toHaveBeenCalledWith(page, ORIGIN);
    const request = { email: EMAIL, startedAtMs: NOW, timeoutMs: 20_000 };
    await expect(options.resolveOtp?.(request)).resolves.toBe('654321');
    expect(mocks.otp).toHaveBeenCalledWith(request);
  });

  it('retains local deterministic auth without requiring Preview custody', async () => {
    vi.stubEnv('GOLDEN_PATH_PREVIEW_CERTIFICATION', '');
    vi.stubEnv('BASE_URL', 'http://localhost:3100');
    vi.stubEnv('DATABASE_URL', '');
    const options: BetterAuthEmailOtpOptions = {
      email: 'gp-local123+e2e@test.jovie.com',
      entryPath: '/signin',
    };
    const page = pageAt('http://localhost:3100/signin');
    await prepareGoldenPathEmailOtp(page, options);
    expect(mocks.prepare).toHaveBeenCalledWith(page, options);
    expect(mocks.prime).not.toHaveBeenCalled();
    expect(mocks.otp).not.toHaveBeenCalled();
  });

  it.each([
    { BASE_URL: 'https://jov.ie' },
    { BASE_URL: 'https://staging.jov.ie' },
    { BASE_URL: 'https://jovie-git-main-jovie.vercel.app' },
    { BASE_URL: `${ORIGIN}/start` },
    { PLAYWRIGHT_TEST_BASE_URL: 'https://jov.ie' },
    { EXPECTED_VERCEL_DEPLOYMENT_ORIGIN: 'https://jov.ie' },
    { EXPECTED_VERCEL_ENVIRONMENT: 'production' },
    { EXPECTED_COMMIT_SHA: 'short' },
    { DATABASE_URL: '' },
    { PROD_DATABASE_HOST: '' },
    { DATABASE_URL: 'postgresql://production-pooler.db.invalid/jovie' },
  ])(
    'refuses unsafe target or database custody before auth: %j',
    async changes => {
      for (const [name, value] of Object.entries(changes))
        vi.stubEnv(name, value);
      await expect(
        prepareGoldenPathEmailOtp(pageAt(), {
          email: EMAIL,
          entryPath: '/signin',
        })
      ).rejects.toThrow();
      expect(mocks.prepare).not.toHaveBeenCalled();
      expect(mocks.otp).not.toHaveBeenCalled();
      expect(mocks.prime).not.toHaveBeenCalled();
    }
  );

  it.each([
    { email: 'customer@example.com' },
    { email: EMAIL, recovery: { initialEmail: 'customer@example.com' } },
  ])('refuses identities outside the canary registry: %j', async identity => {
    await expect(
      prepareGoldenPathEmailOtp(pageAt(), { ...identity, entryPath: '/signin' })
    ).rejects.toThrow('owned canary identities');
    expect(mocks.prepare).not.toHaveBeenCalled();
  });

  it('does not read an OTP after navigation leaves the exact origin', async () => {
    await prepareGoldenPathEmailOtp(pageAt('https://jov.ie/signin'), {
      email: EMAIL,
      entryPath: '/signin',
    });
    const options = preparedOptions();
    expect(() =>
      options.resolveOtp?.({
        email: EMAIL,
        startedAtMs: NOW,
        timeoutMs: 30_000,
      })
    ).toThrow('left the exact deployment origin');
    expect(mocks.otp).not.toHaveBeenCalled();
  });

  it('fails closed if database custody changes after the email request', async () => {
    await prepareGoldenPathEmailOtp(pageAt(), {
      email: EMAIL,
      entryPath: '/signin',
    });
    vi.stubEnv('DATABASE_URL', 'postgresql://production.db.invalid/jovie');
    expect(() =>
      preparedOptions().resolveOtp?.({
        email: EMAIL,
        startedAtMs: NOW,
        timeoutMs: 30_000,
      })
    ).toThrow('database isolation is unverified');
    expect(mocks.otp).not.toHaveBeenCalled();
  });
});

describe('Golden Path Preview first touch', () => {
  it('primes only the validated deployment without signing in or consuming the passage', async () => {
    vi.stubEnv('SYNTHETIC_PASSAGE_KEY', '');
    const page = { route: vi.fn() } as unknown as Page;
    await preparePreviewLanding(page);
    expect(mocks.prime).toHaveBeenCalledExactlyOnceWith(page, ORIGIN);
    expect(mocks.prepare).not.toHaveBeenCalled();
    expect(mocks.otp).not.toHaveBeenCalled();
    expect(page.route).not.toHaveBeenCalled();
    expect(mocks.sensitive).not.toHaveBeenCalled();
  });

  it('rejects unsafe database custody before admitting the landing browser', async () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://production.db.invalid/jovie');
    await expect(preparePreviewLanding(pageAt())).rejects.toThrow(
      'database isolation is unverified'
    );
    expect(mocks.prime).not.toHaveBeenCalled();
  });

  it('leaves local landing navigation unchanged', async () => {
    vi.stubEnv('GOLDEN_PATH_PREVIEW_CERTIFICATION', '');
    await preparePreviewLanding(pageAt('http://localhost:3100'));
    expect(mocks.prime).not.toHaveBeenCalled();
  });

  it('boots protected Preview before the first homepage navigation', () => {
    const spec = readFileSync(
      resolve(__dirname, '../../e2e/golden-path.spec.ts'),
      'utf8'
    );
    const landing = spec.indexOf("await page.goto('/',");
    const bootstrap = spec.indexOf('await preparePreviewLanding(page);');
    expect(landing).toBeGreaterThan(-1);
    expect(bootstrap).toBeGreaterThan(-1);
    expect(bootstrap).toBeLessThan(landing);
    // Protection admission must not replace the journey's fresh auth state.
    expect(spec).toContain(
      'test.use({ storageState: { cookies: [], origins: [] } })'
    );
  });

  it.each([
    ['fanContext', 'fanPage'],
    ['mobileContext', 'mobilePage'],
  ])(
    'admits %s before navigating its signed-out profile page',
    (context, page) => {
      const spec = readFileSync(
        resolve(__dirname, '../../e2e/golden-path.spec.ts'),
        'utf8'
      );
      const start = spec.indexOf(`const ${page} = await ${context}.newPage();`);
      expect(start).toBeGreaterThan(-1);
      const admission = spec.indexOf(
        `await preparePreviewLanding(${page});`,
        start
      );
      const navigation = spec.indexOf(`await ${page}.goto(`, start);
      expect(navigation).toBeGreaterThan(start);
      expect(admission).toBeGreaterThan(start);
      expect(admission).toBeLessThan(navigation);
    }
  );

  function browserRoute(url: string, method = 'POST') {
    const fallback = vi
      .fn<(options?: { headers?: Record<string, string> }) => Promise<void>>()
      .mockResolvedValue(undefined);
    const route = {
      request: () => ({
        url: () => url,
        method: () => method,
        headers: () => ({ existing: 'kept' }),
      }),
      fallback,
    } as unknown as Route;
    return { route, fallback };
  }

  it('mints a valid single-use scope and sends it only to this Preview first touch', async () => {
    let handler: ((route: Route) => Promise<void>) | undefined;
    const page = {
      route: vi.fn(
        async (_pattern: string, next: (route: Route) => Promise<void>) => {
          handler = next;
        }
      ),
    } as unknown as Page;
    await preparePreviewOnboarding(page);
    if (!handler) throw new Error('No first-touch route installed');
    const chat = browserRoute(`${ORIGIN}/api/chat`);
    await handler(chat.route);
    const headers = chat.fallback.mock.calls[0]?.[0]?.headers;
    const token = headers?.[PASSAGE_TOKEN_HEADER];
    expect(headers).toMatchObject({
      existing: 'kept',
      'x-synthetic-monitoring': 'prod-cert',
    });
    expect(
      verifyPassageToken(token, KEY, 'onboarding_chat', NOW / 1000)
    ).toMatchObject({
      ok: true,
      claims: {
        scp: 'onboarding_chat',
        run: 'golden-path-123456789-2',
        exp: NOW / 1000 + 300,
      },
    });
    expect(
      verifyPassageToken(token, KEY, 'canary_checkout', NOW / 1000).ok
    ).toBe(false);
    expect(mocks.sensitive.mock.calls.flat(2)).toContain(token);

    const start = browserRoute(`${ORIGIN}/start?starter_prompt=hello`, 'GET');
    await handler(start.route);
    expect(
      start.fallback.mock.calls[0]?.[0]?.headers?.[PASSAGE_TOKEN_HEADER]
    ).toBe(token);
    for (const [url, method] of [
      ['https://jov.ie/api/chat', 'POST'],
      ['https://api.stripe.com/api/chat', 'POST'],
      [`${ORIGIN}/api/auth/sign-in/email-otp`, 'POST'],
      [`${ORIGIN}/api/chat`, 'GET'],
    ]) {
      const outside = browserRoute(url, method);
      await handler(outside.route);
      expect(outside.fallback).toHaveBeenCalledWith();
    }
  });

  it('requires the existing passage key before installing any route', async () => {
    vi.stubEnv('SYNTHETIC_PASSAGE_KEY', 'invalid');
    const route = vi.fn();
    await expect(
      preparePreviewOnboarding({ route } as unknown as Page)
    ).rejects.toThrow('SYNTHETIC_PASSAGE_KEY');
    expect(route).not.toHaveBeenCalled();
    expect(mocks.prime).not.toHaveBeenCalled();
  });

  it('does nothing in the local lane', async () => {
    vi.stubEnv('GOLDEN_PATH_PREVIEW_CERTIFICATION', '');
    const route = vi.fn();
    await preparePreviewOnboarding({ route } as unknown as Page);
    expect(route).not.toHaveBeenCalled();
  });

  it('creates only existing scoped canary addresses and preserves the local email pattern', () => {
    expect(isPreviewCertification()).toBe(true);
    expect(freshGoldenPathEmail('run-123456')).toBe(
      'browse-ready+synthetic-prodcert-run123456@jov.ie'
    );
    vi.stubEnv('GOLDEN_PATH_PREVIEW_CERTIFICATION', '');
    expect(freshGoldenPathEmail('run-123456')).toBe(
      'gp-run123456+e2e@test.jovie.com'
    );
  });
});

describe('signup funnel on /start', () => {
  const auth = { step: 'auth_start' };
  const reached = { step: 'qualified' };
  const dropped = { step: 'qualified', outcome: 'dropped', reason: 'waitlist' };
  function observe(
    ...events: { step: string; outcome?: string; reason?: string }[]
  ) {
    const on = vi.fn();
    const verify = observeSetupStarts({ on } as unknown as Page);
    const send = on.mock.calls[0][1];
    for (const event of events) {
      send({
        method: () => 'POST',
        url: () => 'https://example.com/api/journey/step',
        headers: () => ({ referer: 'https://example.com/start?handle=test' }),
        postDataJSON: () => ({ funnel: 'artist_signup', ...event }),
      });
    }
    return verify;
  }

  it.each([
    ['waitlist:v1', dropped],
    ['instant_access:v1', reached],
    ['golden_path_admitted:v1', { ...reached, outcome: 'reached' }],
  ] as const)(
    'requires one qualifying event then auth for %s',
    async (header, event) => {
      await expect(observe(event, auth)(header)).resolves.toBeUndefined();
    }
  );
});

import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  inboxAddresses,
  runInboxDelivery,
} from '../../golden-path-walk/run-inbox-delivery.mjs';

const root = new URL('../../../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const EMAIL = 'signup+synthetic-canary-pool001@canary.example.test';
const TOKEN = 'release-token-fixture';
const env = {
  CRON_SECRET: 'fixture',
  E2E_PROD_OTP_CHECK_TOKEN: 'fixture',
  E2E_PROD_OTP_CHECK_URL: 'https://otp.example.test/latest',
  E2E_PROD_SIGNUP_EMAIL_BASE: 'signup@canary.example.test',
};

function run(overrides = {}) {
  const lines = [];
  const deps = {
    env,
    lease: vi.fn(async action =>
      action === 'create'
        ? { email: EMAIL, leaseId: 'lease-1', releaseToken: TOKEN }
        : { ok: true }
    ),
    walk: vi.fn(async () => ({ deliveryMs: 2400, exitCode: 0 })),
    print: line => lines.push(line),
    runId: 'inbox-1',
    ...overrides,
  };
  return { lines, deps, passed: runInboxDelivery(deps) };
}

describe('inbox delivery proof', () => {
  it('leases an inbox address, signs up once and releases it', async () => {
    const { lines, deps, passed } = run();
    expect(await passed).toBe(true);
    expect(deps.lease).toHaveBeenNthCalledWith(1, 'create', {
      owner: 'inbox-delivery',
      runId: 'inbox-1',
      purpose: 'walk',
      ttlHours: 1,
      inbox: true,
    });
    expect(deps.walk).toHaveBeenCalledExactlyOnceWith(EMAIL);
    expect(deps.lease).toHaveBeenLastCalledWith('release', {
      leaseId: 'lease-1',
      releaseToken: TOKEN,
    });
    expect(lines).toEqual([
      'result: an emailed code signed up a new account; delivered in 2400 ms',
      'test account: released for cleanup',
    ]);
  });

  it('is blocked, naming the setting, before leasing', async () => {
    const { lines, deps, passed } = run({
      env: { ...env, E2E_PROD_OTP_CHECK_TOKEN: ' ' },
    });
    expect(await passed).toBe(false);
    expect(lines).toEqual([
      'result: blocked; missing E2E_PROD_OTP_CHECK_TOKEN',
    ]);
    expect(deps.lease).not.toHaveBeenCalled();
  });

  it('is blocked without signing up when no clean address is free', async () => {
    const { lines, deps, passed } = run({
      lease: vi.fn(async () => {
        throw new Error(`no_free_inbox_address ${EMAIL}`);
      }),
    });
    expect(await passed).toBe(false);
    expect(lines).toEqual(['result: blocked; no clean inbox address to lease']);
    expect(deps.walk).not.toHaveBeenCalled();
  });

  it.each([
    ['a server error', new Error(`create failed: HTTP 500 ${EMAIL}`)],
    ['no network', new TypeError('fetch failed')],
  ])('does not blame the address pool for %s', async (_, error) => {
    const { lines, deps, passed } = run({
      lease: vi.fn(async () => {
        throw error;
      }),
    });
    expect(await passed).toBe(false);
    expect(lines).toEqual(['result: blocked; the lease request failed']);
    expect(deps.walk).not.toHaveBeenCalled();
  });

  it.each([
    'browse-ready+synthetic-prodcert-lfixture@jov.ie',
    'signup+synthetic-canary-pool003@canary.example.test',
    'signup+synthetic-canary-pool001@example.test',
  ])('never signs up %s, and releases it', async email => {
    const { lines, deps, passed } = run({
      lease: vi.fn(async () => ({
        email,
        leaseId: 'lease-1',
        releaseToken: TOKEN,
      })),
    });
    expect(await passed).toBe(false);
    expect(deps.walk).not.toHaveBeenCalled();
    expect(lines).toEqual([
      'result: blocked; the leased address is not on the canary inbox',
      'test account: released for cleanup',
    ]);
  });

  it.each([
    ['a failed browser run', async () => ({ deliveryMs: 2400, exitCode: 1 })],
    [
      'a killed browser run',
      async () => ({ deliveryMs: 2400, exitCode: null }),
    ],
    ['no delivery time', async () => ({ exitCode: 0 })],
    [
      'an error',
      async () => {
        throw new Error(`${EMAIL} ${TOKEN}`);
      },
    ],
  ])(
    'fails on %s, keeps the lease and prints no private values',
    async (_, walk) => {
      const { lines, deps, passed } = run({ walk });
      expect(await passed).toBe(false);
      expect(deps.lease).toHaveBeenCalledTimes(1);
      expect(lines).toEqual([
        'result: failed',
        'test account: kept until its lease expires within an hour',
      ]);
    }
  );

  it('offers exactly two addresses on the untagged mailbox', () => {
    expect(inboxAddresses('Signup+other@Canary.Example.Test')).toEqual([
      EMAIL,
      'signup+synthetic-canary-pool002@canary.example.test',
    ]);
  });

  it('stays out of release certification and never gets a database', () => {
    const workflow = read('.github/workflows/inbox-delivery-proof.yml');
    expect(workflow).not.toMatch(/DATABASE_URL|PROD_CERT|BETTER_AUTH_SECRET/u);
    expect(workflow).toContain('--only-secrets=CRON_SECRET --no-fallback');
    for (const path of [
      '.github/workflows/postdeploy-probes.yml',
      'scripts/lib/prod-cert-probes.mjs',
      'apps/web/lib/ovie/certifications/certification-spec.ts',
    ]) {
      expect(read(path)).not.toMatch(/inbox-delivery/u);
    }
    const spec = read('apps/web/tests/e2e/prod-inbox-delivery.spec.ts');
    expect(read('apps/web/playwright.config.inbox-delivery.ts')).toContain(
      'retries: 0'
    );
    expect(spec).not.toMatch(/certStep|DATABASE_URL|production-auth-otp/u);
  });
});

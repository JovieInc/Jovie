import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { runInboxDelivery } from '../../golden-path-walk/run-inbox-delivery.mjs';

const root = new URL('../../../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const EMAIL = 'signup+synthetic-canary-' + 'a'.repeat(20) + '@inbound.jov.ie';
const TOKEN = 'release-token-fixture';
const env = {
  CRON_SECRET: 'fixture',
  RESEND_RECEIVING_API_KEY: 'fixture',
};

function run(overrides = {}) {
  const lines = [];
  const deps = {
    env,
    setup: vi.fn(),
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

  it('walks the same lease on the alternate company domain', async () => {
    const email = EMAIL.replace('inbound.jov.ie', 'notify.jov.ie');
    const { passed, deps } = run({
      lease: vi.fn(async () => ({
        email,
        leaseId: 'lease-1',
        releaseToken: TOKEN,
      })),
    });
    expect(await passed).toBe(true);
    expect(deps.walk).toHaveBeenCalledExactlyOnceWith(email);
  });

  it('reports missing receiving setup without leasing or claiming a pass', async () => {
    const { lines, deps, passed } = run({
      env: { ...env, RESEND_RECEIVING_API_KEY: ' ' },
    });
    expect(await passed).toBe('unconfigured');
    expect(deps.setup).toHaveBeenCalledWith('unconfigured');
    expect(lines).toEqual(['result: not set up yet']);
    expect(deps.lease).not.toHaveBeenCalled();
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
    expect(lines).toEqual(['result: blocked; lease failed']);
    expect(deps.walk).not.toHaveBeenCalled();
  });

  it.each([
    'browse-ready+synthetic-prodcert-lfixture@jov.ie',
    'signup+synthetic-canary-pool003@canary.example.test',
    'signup+synthetic-canary-pool001@example.test',
  ])('never marks an untrusted recipient successful', async email => {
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
      'test account: kept until its lease expires within an hour',
    ]);
  });

  it('fails without the lease credential once the inbox is configured', async () => {
    const { passed, deps } = run({ env: { ...env, CRON_SECRET: '' } });
    expect(await passed).toBe(false);
    expect(deps.lease).not.toHaveBeenCalled();
  });
  it.each([
    ['late mail', async () => ({ deliveryMs: 120_001, exitCode: 0 })],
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
      expect(deps.setup).toHaveBeenCalledWith('leased');
      expect(deps.lease).toHaveBeenCalledTimes(1);
      expect(lines).toEqual([
        'result: failed',
        'test account: kept until its lease expires within an hour',
      ]);
    }
  );

  it('uses released builds, trusted main mail changes and the existing clock', () => {
    const controller = read('.github/workflows/production-controller.yml');
    const workflow = read('.github/workflows/inbox-delivery-proof.yml');
    expect(controller).toContain(
      "needs.production-release.outputs.released == 'true' }}\n    uses: ./.github/workflows/inbox-delivery-proof.yml"
    );
    expect(workflow).toContain('clock_prod_golden_path_cert');
    expect(workflow).toContain('branches: [main]');
    expect(workflow).toContain('apps/web/lib/email/templates/auth-otp.ts');
    expect(workflow).not.toContain('pull_request');
    expect(workflow + controller).not.toContain(
      'secrets.RESEND_RECEIVING_API_KEY'
    );
    expect(workflow).toContain('--no-exit-on-missing-only-secrets');
    expect(workflow).not.toContain('schedule:');
  });
  it('reads Skipped, never Passed, until the inbox is switched on', () => {
    const workflow = read('.github/workflows/inbox-delivery-proof.yml');
    const job = workflow.slice(
      workflow.indexOf('  proof:'),
      workflow.indexOf('  report-setup:')
    );
    const [head, steps] = job.split('    steps:');
    expect(head).toContain("vars.INBOX_DELIVERY_ENABLED == 'true' &&");
    expect(steps).not.toContain('INBOX_DELIVERY_ENABLED');
  });
  it('stays out of release certification and never gets a database', () => {
    const workflow = read('.github/workflows/inbox-delivery-proof.yml');
    expect(workflow).not.toMatch(/DATABASE_URL|PROD_CERT|BETTER_AUTH_SECRET/u);
    expect(workflow).toContain(
      '--only-secrets=CRON_SECRET,RESEND_RECEIVING_API_KEY'
    );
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

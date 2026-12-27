#!/usr/bin/env node
// Release and clock production proof that a sign-in email arrives and signs up a new
// account (JOV-17790). It is not admission, Google sign-in or release proof.
// The repository is public, so this prints one fixed result. The address, the
// code and browser diagnostics never go to a logger.
import { spawn } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';

const ORIGIN = 'https://jov.ie';
const LEASE_OWNER = 'inbox-delivery';
const WALK_LIMIT_MS = 5 * 60_000;

/**
 * Lease an address and sign up once. The lease is released early only when no
 * sign-up can still be in flight: a failed walk may have one that lands late,
 * and an account made after its lease closes is never cleaned up.
 * @param {{
 *   env: Record<string, string | undefined>,
 *   lease: (action: string, body: object) => Promise<any>,
 *   walk: (email: string) => Promise<{ deliveryMs?: number, exitCode: number | null }>,
 *   setup?: (state: 'unconfigured' | 'leased') => void,
 *   print: (line: string) => void, runId: string
 * }} deps
 */
export async function runInboxDelivery({
  env,
  lease,
  walk,
  print,
  runId,
  setup,
}) {
  if (!env.RESEND_RECEIVING_API_KEY?.trim()) {
    setup?.('unconfigured');
    print('result: not set up yet');
    return 'unconfigured';
  }
  if (!env.CRON_SECRET?.trim()) {
    print('result: blocked; lease authentication unavailable');
    return false;
  }
  let leased;
  try {
    leased = await lease('create', {
      owner: LEASE_OWNER,
      runId,
      purpose: 'walk',
      ttlHours: 1,
      inbox: true,
    });
    if (!leased?.email || !leased.leaseId || !leased.releaseToken)
      throw new Error('incomplete lease');
  } catch {
    print('result: blocked; lease failed');
    return false;
  }
  // After leasing, the existing frequent job owns the single delivery repair.
  setup?.('leased');
  let passed = false;

  try {
    if (
      !/^signup\+synthetic-canary-[a-f0-9]{20}@(?:inbound|notify)\.jov\.ie$/u.test(
        leased.email
      )
    ) {
      print('result: blocked; the leased address is not on the canary inbox');
    } else {
      const { deliveryMs, exitCode } = await walk(leased.email);
      passed =
        exitCode === 0 &&
        Number.isSafeInteger(deliveryMs) &&
        (deliveryMs ?? -1) >= 0 &&
        deliveryMs < 120_000;

      print(
        passed
          ? `result: an emailed code signed up a new account; delivered in ${deliveryMs} ms`
          : 'result: failed'
      );
    }
  } catch {
    print('result: failed');
  }
  if (!passed) {
    print('test account: kept until its lease expires within an hour');
    return false;
  }
  try {
    await lease('release', {
      leaseId: leased.leaseId,
      releaseToken: leased.releaseToken,
    });
    print('test account: released for cleanup');
  } catch {
    print('test account: not released; its lease expires within an hour');
    return false;
  }
  return passed;
}

/** Run the browser test once, without the lease secret or a database. */
async function walkOnce(dir, email) {
  const resultFile = join(dir, 'result.json');
  const exitCode = await new Promise((resolve, reject) => {
    const child = spawn(
      'pnpm',
      [
        'exec',
        'playwright',
        'test',
        '--config=playwright.config.inbox-delivery.ts',
        `--output=${join(dir, 'output')}`,
      ],
      {
        cwd: fileURLToPath(new URL('../../apps/web/', import.meta.url)),
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH,
          RESEND_RECEIVING_API_KEY: process.env.RESEND_RECEIVING_API_KEY,
          CI: 'true',
          INBOX_PROOF_EMAIL: email,
          INBOX_PROOF_RESULT_FILE: resultFile,
        },
        stdio: 'ignore',
        timeout: WALK_LIMIT_MS,
      }
    );
    child.once('error', reject);
    child.once('exit', resolve);
  });
  const { deliveryMs } = JSON.parse(readFileSync(resultFile, 'utf8'));
  return { deliveryMs, exitCode };
}

async function main() {
  const { callTestAccountLease } = await tsImport(
    '../../apps/web/lib/accounts/test-account-lease-client.ts',
    {
      parentURL: import.meta.url,
      tsconfig: fileURLToPath(
        new URL('../../apps/web/tsconfig.json', import.meta.url)
      ),
    }
  );
  const dir = mkdtempSync(join(tmpdir(), 'inbox-delivery-'));
  try {
    return await runInboxDelivery({
      env: process.env,
      lease: (action, body) =>
        callTestAccountLease({
          action,
          origin: ORIGIN,
          secret: process.env.CRON_SECRET,
          body,
        }),
      walk: email => walkOnce(dir, email),
      setup: state => {
        if (process.env.GITHUB_OUTPUT)
          appendFileSync(process.env.GITHUB_OUTPUT, `setup=${state}\n`);
      },
      print: line => {
        process.stdout.write(`${line}\n`);
        if (process.env.GITHUB_STEP_SUMMARY)
          appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`);
      },
      runId: `inbox-${process.env.GITHUB_RUN_ID ?? Date.now()}`,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().then(
    passed => {
      process.exitCode = passed === true || passed === 'unconfigured' ? 0 : 1;
    },
    () => {
      process.stdout.write('result: failed before the walk could report\n');
      process.exitCode = 1;
    }
  );
}

#!/usr/bin/env node
// Twice-daily production proof that a sign-in email arrives and signs up a new
// account (JOV-17790). It is not admission, Google sign-in or release proof.
// The repository is public, so this prints one fixed result. The address, the
// code and the browser output stay in a private folder deleted before exit.
import { spawn } from 'node:child_process';
import {
  appendFileSync,
  closeSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';

const ORIGIN = 'https://jov.ie';
const LEASE_OWNER = 'inbox-delivery';
const WALK_LIMIT_MS = 5 * 60_000;
const SETTINGS = [
  'CRON_SECRET',
  'E2E_PROD_OTP_CHECK_TOKEN',
  'E2E_PROD_OTP_CHECK_URL',
  'E2E_PROD_SIGNUP_EMAIL_BASE',
];

/** The two addresses with a routing rule to the canary inbox. */
export function inboxAddresses(mailboxBase) {
  const [local, domain] = mailboxBase.trim().toLowerCase().split('@');
  return ['pool001', 'pool002'].map(
    tag => `${local.split('+')[0]}+synthetic-canary-${tag}@${domain}`
  );
}

/**
 * Lease an address and sign up once. The lease is released early only when no
 * sign-up can still be in flight: a failed walk may have one that lands late,
 * and an account made after its lease closes is never cleaned up.
 * @param {{
 *   env: Record<string, string | undefined>,
 *   lease: (action: string, body: object) => Promise<any>,
 *   walk: (email: string) => Promise<{ deliveryMs?: number, exitCode: number | null }>,
 *   print: (line: string) => void, runId: string
 * }} deps
 */
export async function runInboxDelivery({ env, lease, walk, print, runId }) {
  const missing = SETTINGS.filter(name => !env[name]?.trim());
  if (missing.length > 0) {
    print(`result: blocked; missing ${missing.join(', ')}`);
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
  } catch (error) {
    print(
      String(error).includes('no_free_inbox_address')
        ? 'result: blocked; no clean inbox address to lease'
        : 'result: blocked; the lease request failed'
    );
    return false;
  }
  let passed = false;
  let settled = false;
  try {
    if (
      !inboxAddresses(env.E2E_PROD_SIGNUP_EMAIL_BASE ?? '').includes(
        leased.email
      )
    ) {
      settled = true;
      print('result: blocked; the leased address is not on the canary inbox');
    } else {
      const { deliveryMs, exitCode } = await walk(leased.email);
      passed =
        exitCode === 0 &&
        Number.isSafeInteger(deliveryMs) &&
        (deliveryMs ?? -1) >= 0;
      settled = passed;
      print(
        passed
          ? `result: an emailed code signed up a new account; delivered in ${deliveryMs} ms`
          : 'result: failed'
      );
    }
  } catch {
    print('result: failed');
  }
  if (!settled) {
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
  }
  return passed;
}

/** Run the browser test once, without the lease secret or a database. */
async function walkOnce(dir, email) {
  const log = openSync(join(dir, 'walk.log'), 'w', 0o600);
  const resultFile = join(dir, 'result.json');
  const {
    CRON_SECRET: _cronSecret,
    DATABASE_URL: _databaseUrl,
    GITHUB_STEP_SUMMARY: _stepSummary,
    ...env
  } = process.env;
  try {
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
            ...env,
            CI: 'true',
            INBOX_PROOF_EMAIL: email,
            INBOX_PROOF_RESULT_FILE: resultFile,
          },
          stdio: ['ignore', log, log],
          timeout: WALK_LIMIT_MS,
        }
      );
      child.once('error', reject);
      child.once('exit', resolve);
    });
    const { deliveryMs } = JSON.parse(readFileSync(resultFile, 'utf8'));
    return { deliveryMs, exitCode };
  } finally {
    closeSync(log);
  }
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
      process.exitCode = passed ? 0 : 1;
    },
    () => {
      process.stdout.write('result: failed before the walk could report\n');
      process.exitCode = 1;
    }
  );
}

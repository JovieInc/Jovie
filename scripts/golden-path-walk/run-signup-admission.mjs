#!/usr/bin/env node
import { spawn } from 'node:child_process';
import {
  appendFileSync,
  closeSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';
// One production sign-up as a leased test artist, up to the admission decision.
// The repository is public, so this prints only fixed step names and one fixed
// result. Everything the walk and the lease service return (address, code,
// release token, claim response, video) stays in a private folder that is
// deleted before exit.
import { customerReport, customerWidth } from './first-customer.mjs';
import { ADMITTED } from './flow-signup-admission.mjs';

const staging = process.argv.includes('--staging-checkout');
const ORIGIN = staging ? 'https://staging.jov.ie' : 'https://jov.ie';
const LEASE_OWNER = 'signup-admission';
const WALK_LIMIT_MS = 10 * 60_000;
/** Sign up as an artist with known accounts, and pass only if they are found. */
const listed = process.env.LISTED_ARTIST === '1';

/**
 * A signed-out visitor may open a leased sign-up walk's page only while its
 * run id names a width (`ORDINARY_RUN_PUBLICATION_ALLOWED_SQL`). The staging
 * checkout walk makes that visit at walk.mjs's default 1440 width.
 */
export function walkRunId(run, width, isStaging) {
  const size = width || (isStaging ? 1440 : null);
  return `signup-${run}${size ? '-' + size : ''}`;
}

/** Step titles that may be printed; any other title prints as `other step`. */
const PUBLIC_STEPS = new Set([
  'homepage',
  'claim chat',
  'who are you step',
  'signed in and onboarding claimed',
  'stripe test checkout',
  'checkout offer',
  'private profile confirmed',
  'published artist confirmed',
  'stripe test navigation',
  'artist catalog preview',
  'handle confirmed',
  'signup otp step',
  'admission decided',
  'account search',
  'failure state',
]);

/** The only answers an account search may print. */
const ACCOUNT_SEARCH = new Set([
  'found',
  'nothing listed',
  'waiting',
  'not started',
]);

const RESULTS = {
  'admitted-awaiting-proof':
    'admitted; the page is private until ownership is confirmed',
  'admitted-public': 'admitted; the page is live',
  waitlisted: 'waitlisted',
  undecided: 'undecided; the sign-up checks gave no answer',
  failed: 'failed',
};

/** Public lines and the pass decision for one walk's `steps.json`. */
export function publicReport(steps, exitCode) {
  const list = Array.isArray(steps) ? steps : [];
  if (staging) {
    const passed =
      exitCode === 0 && list.at(-1)?.title === 'stripe test checkout';
    return {
      result: passed ? 'checkout' : 'failed',
      passed,
      lines: list.map(step => {
        if (step?.title === 'claim response') {
          return `claim ready=${step.ready === true} pending=${step.pending === true} linked=${step.linked === true}`;
        }
        return `step: ${PUBLIC_STEPS.has(step?.title) ? step.title : 'other step'}`;
      }),
    };
  }
  const recorded = list
    .filter(step => step?.title === 'admission decided')
    .at(-1)?.admission;
  const searched = list
    .filter(step => step?.title === 'account search')
    .at(-1)?.accounts;
  let result = Object.hasOwn(RESULTS, recorded ?? '') ? recorded : 'failed';
  if (ADMITTED.has(result) && exitCode !== 0) result = 'failed';
  return {
    result,
    passed: ADMITTED.has(result),
    lines: [
      ...list.map(
        step =>
          `step: ${PUBLIC_STEPS.has(step?.title) ? step.title : 'other step'}`
      ),
      `other accounts: ${ACCOUNT_SEARCH.has(searched) ? searched : 'not checked'}`,
      `result: ${RESULTS[result]}`,
    ],
  };
}

/** The same report, passing only when the artist's other accounts were found. */
export function listedArtistReport(steps, exitCode) {
  const report = publicReport(steps, exitCode);
  const found = report.lines.includes('other accounts: found');
  return { ...report, passed: report.passed && found };
}

/**
 * Lease an address, walk once, release the lease whatever happened.
 * @param {{
 *   selectArtist: () => Promise<{ name: string, url: string }>,
 *   lease: (action: string, body: object) => Promise<any>,
 *   walk: (env: Record<string, string>) => Promise<{ steps: unknown, exitCode: number | null }>,
 *   print: (line: string) => void, runId: string, reportSteps?: typeof publicReport
 * }} deps
 */
export async function runSignupAdmission({
  selectArtist,
  lease,
  walk,
  print,
  runId,
  reportSteps = publicReport,
}) {
  let artist;
  try {
    artist = await selectArtist();
  } catch {
    print('result: stopped before sign-up; no test artist confirmed free');
    return false;
  }
  let leased;
  try {
    leased = await lease('create', {
      owner: LEASE_OWNER,
      runId,
      purpose: 'walk',
      ttlHours: 2,
    });
    if (!leased?.email || !leased.leaseId || !leased.releaseToken)
      throw new Error('incomplete lease');
  } catch {
    print('result: stopped before sign-up; no test account');
    return false;
  }
  let passed = false;
  try {
    const { steps, exitCode } = await walk({
      EMAIL: leased.email,
      ARTIST: artist.name,
      ARTIST_SPOTIFY: artist.url,
    });
    const report = reportSteps(steps, exitCode);
    for (const line of report.lines) print(line);
    passed = report.passed;
  } catch {
    print('result: failed');
  } finally {
    try {
      await lease('release', {
        leaseId: leased.leaseId,
        releaseToken: leased.releaseToken,
      });
      print('test account: released for cleanup');
    } catch {
      if (staging || reportSteps === customerReport) passed = false;
      print('test account: not released; its lease expires within 2 hours');
    }
  }
  return passed;
}

function loadWeb(path) {
  return tsImport(`../../apps/web/${path}`, {
    parentURL: import.meta.url,
    tsconfig: fileURLToPath(
      new URL('../../apps/web/tsconfig.json', import.meta.url)
    ),
  });
}

/** Run walk.mjs with all of its output sent to a file in `dir`. */
async function walkOnce(dir, env) {
  const log = openSync(join(dir, 'walk.log'), 'w', 0o600);
  const out = join(dir, 'run');
  try {
    const exitCode = await new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [fileURLToPath(new URL('./walk.mjs', import.meta.url))],
        {
          env: {
            ...process.env,
            ...env,
            ORIGIN,
            OUT: out,
            FLOW: staging
              ? './flow-new-user.mjs'
              : './flow-signup-admission.mjs',
          },
          stdio: env.CUSTOMER_RUN ? 'ignore' : ['ignore', log, log],
          timeout: WALK_LIMIT_MS,
        }
      );
      const stop = () => child.kill('SIGTERM');
      process.once('SIGTERM', stop);
      process.once('SIGINT', stop);
      child.once('error', reject);
      child.once('exit', code => {
        process.off('SIGTERM', stop);
        process.off('SIGINT', stop);
        resolve(code);
      });
    });
    const steps = JSON.parse(readFileSync(join(out, 'steps.json'), 'utf8'));
    if (staging && exitCode !== 0) {
      const { failure } = JSON.parse(
        readFileSync(join(out, 'meta.json'), 'utf8')
      );
      const line = /flow-new-user\.mjs:(\d{1,4}):/u.exec(failure)?.[1];
      if (line)
        process.stdout.write(
          `Walk stopped at flow-new-user.mjs line ${line}\n`
        );
    }
    return { steps, exitCode };
  } finally {
    closeSync(log);
  }
}

async function main() {
  const width = customerWidth(process.env);
  if (staging && (width || process.env.JOVIE_ENV !== 'staging')) {
    throw new Error('Staging checkout requires the staging environment');
  }
  // A width opens the walk's page to signed-out visitors. This artist is not
  // ours to show, so their walk must stay hidden and off the checkout path.
  if (listed && (width || staging)) {
    throw new Error('A listed artist may only take the hidden admission walk');
  }
  const runId = walkRunId(
    process.env.GITHUB_RUN_ID ?? Date.now(),
    width,
    staging
  );
  const { callTestAccountLease } = await loadWeb(
    'lib/accounts/test-account-lease-client.ts'
  );
  const {
    LISTED_E2E_ARTIST,
    SHARED_E2E_ARTIST_POOL,
    selectUnclaimedCertArtist,
  } = await loadWeb('lib/synthetic/prodcert-artist-fixture.ts');
  const pool = listed ? [LISTED_E2E_ARTIST] : SHARED_E2E_ARTIST_POOL;
  const require = createRequire(
    new URL('../../apps/web/package.json', import.meta.url)
  );
  // A variable keeps the scripts typecheck from resolving it at the repo root.
  const neonModule = '@neondatabase/serverless';
  const { neon } = require(neonModule);
  const sql = neon(process.env.DATABASE_URL);
  const dir = mkdtempSync(join(tmpdir(), 'signup-admission-'));
  const print = line => {
    process.stdout.write(`${line}\n`);
    if (process.env.GITHUB_STEP_SUMMARY)
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`);
  };
  try {
    return await runSignupAdmission({
      selectArtist: () =>
        selectUnclaimedCertArtist(pool, async spotifyId => {
          const rows =
            await sql`SELECT 1 FROM creator_profiles WHERE spotify_id = ${spotifyId} LIMIT 1`;
          return rows.length > 0;
        }),
      lease: (action, body) =>
        callTestAccountLease({
          action,
          origin: ORIGIN,
          secret: process.env.CRON_SECRET,
          body,
        }),
      walk: async env => {
        if (!width && !staging) return walkOnce(dir, env);
        const [lease] = await sql`SELECT 1 AS active FROM test_account_leases
          WHERE email=${env.EMAIL} AND owner=${LEASE_OWNER} AND run_id=${runId}
            AND purpose='walk' AND expires_at > now() AND released_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM users WHERE email=${env.EMAIL})`;
        if (
          !lease ||
          !/^browse-ready\+synthetic-prodcert-l[a-f0-9]{20}@jov\.ie$/u.test(
            env.EMAIL
          )
        )
          throw new Error('Not a fresh lease');
        if (staging) return walkOnce(dir, env);
        return walkOnce(dir, {
          ...env,
          MOBILE: width === 390 ? '1' : '',
          CUSTOMER_RUN: runId,
        });
      },
      reportSteps: listed
        ? listedArtistReport
        : width
          ? customerReport
          : publicReport,
      print,
      runId,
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

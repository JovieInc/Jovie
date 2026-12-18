#!/usr/bin/env node
/**
 * Env contract, store half: does Vercel actually have every key the contract
 * requires, in every environment it names?
 *
 * Merge rule: the PR fails when a requirement it introduces (a new key, or a
 * new environment on an existing key) is missing from Vercel. Gaps that
 * predate the PR are listed as warnings and in the summary; the paydown work
 * owns them, so one missing legacy secret never stops every PR.
 *
 * Names only: the Vercel listing is reduced to key, target and git branch
 * before anything else sees it. No value is read, kept or printed.
 *
 *   node scripts/env-contract/store-check.mjs --base <git-rev> [--report <file.json>]
 *
 * Env: VERCEL_TOKEN, VERCEL_PROJECT_ID, VERCEL_ORG_ID (team). GITHUB_STEP_SUMMARY optional.
 */
import { appendFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  CONTRACT_PATH,
  evaluateStore,
  fetchVercelPresence,
  introducedRequirements,
  loadJson,
  readAtRevision,
  revisionExists,
} from './lib.mjs';

function argValue(argv, flag) {
  const index = argv.indexOf(flag);
  return index >= 0 ? argv[index + 1] : undefined;
}

function describe(list) {
  return list
    .map(({ key, environment }) => `${key} (${environment})`)
    .join(', ');
}

export async function run({
  root = process.cwd(),
  argv = process.argv.slice(2),
  env = process.env,
  fetchImpl = fetch,
  log = console.log,
  readBase = readAtRevision,
  hasRevision = revisionExists,
  summaryPath = env.GITHUB_STEP_SUMMARY,
  attempts = 3,
} = {}) {
  const headContract = loadJson(root, CONTRACT_PATH);
  if (!headContract) {
    log(`::error::${CONTRACT_PATH} is missing`);
    return 1;
  }
  const baseRevision = argValue(argv, '--base');
  if (!baseRevision) {
    log('::error::--base <git-rev> is required');
    return 2;
  }
  const baseText = readBase(root, baseRevision, CONTRACT_PATH);
  // Launch day: the base revision exists but has no contract yet, so every
  // requirement already lived in production-release.yml and validate-env.ts.
  // Nothing is new; gaps warn and the paydown owns them.
  const launch = baseText === null && hasRevision(root, baseRevision);
  const baseContract = launch
    ? headContract
    : baseText
      ? JSON.parse(baseText)
      : null;
  const introduced = introducedRequirements(baseContract, headContract);
  const introducedList = [...introduced].flatMap(([key, envs]) =>
    envs.map(environment => ({ key, environment }))
  );

  const summary = ['## Env contract: Vercel store check', ''];
  if (launch)
    summary.push(
      'Launch run: the base has no contract yet, so no requirement counts as new.',
      ''
    );
  const finish = code => {
    if (summaryPath) appendFileSync(summaryPath, `${summary.join('\n')}\n`);
    return code;
  };

  if (!env.VERCEL_TOKEN || !env.VERCEL_PROJECT_ID) {
    const reason = 'no Vercel token in this run (fork PR or missing secret)';
    if (introducedList.length > 0) {
      log(
        `::error::Cannot confirm new env requirements without Vercel access: ${describe(introducedList)}`
      );
      summary.push(
        `Blocked: ${reason}, and this PR adds requirements that must be confirmed: ${describe(introducedList)}.`
      );
      return finish(1);
    }
    log(
      `::warning::Env contract store check skipped: ${reason}. This PR adds no env requirements.`
    );
    summary.push(`Skipped: ${reason}. This PR adds no env requirements.`);
    return finish(0);
  }

  const listing = await fetchVercelPresence({
    token: env.VERCEL_TOKEN,
    projectId: env.VERCEL_PROJECT_ID,
    teamId: env.VERCEL_ORG_ID,
    fetchImpl,
    retries: attempts,
  });
  if (!listing.ok) {
    if (introducedList.length > 0) {
      log(
        `::error::Vercel env listing failed (${listing.reason}); cannot confirm: ${describe(introducedList)}`
      );
      summary.push(
        `Blocked: Vercel env listing failed (${listing.reason}), and this PR adds requirements: ${describe(introducedList)}.`
      );
      return finish(1);
    }
    log(
      `::warning::Vercel env listing failed (${listing.reason}). This PR adds no env requirements, so it is not blocked.`
    );
    summary.push(
      `Degraded: Vercel env listing failed (${listing.reason}). This PR adds no env requirements.`
    );
    return finish(0);
  }

  const { blocking, existing } = evaluateStore({
    baseContract,
    headContract,
    presence: listing.presence,
  });
  const reportPath = argValue(argv, '--report');
  if (reportPath) {
    writeFileSync(
      reportPath,
      `${JSON.stringify({ schema: 'jovie.env-contract-gaps/v1', introduced: introducedList, blocking, existing }, null, 2)}\n`
    );
  }

  summary.push(
    `Checked ${Object.keys(headContract.keys ?? {}).length} declared keys against ${listing.count} Vercel env entries (names only).`,
    ''
  );
  if (introducedList.length > 0)
    summary.push(
      `New requirements in this PR: ${describe(introducedList)}.`,
      ''
    );
  if (blocking.length > 0) {
    for (const { key, environment } of blocking) {
      log(
        `::error::${key} is required in ${environment} by this PR but is not set in Vercel (${environment}).`
      );
    }
    summary.push(
      `**Blocked:** set these in Vercel before merging: ${describe(blocking)}.`,
      'Set the value in the Vercel project for that environment (not branch-scoped), then re-run this check.',
      ''
    );
  }
  if (existing.length > 0) {
    log(
      `::warning::${existing.length} env gaps predate this PR (paydown owns them): ${describe(existing)}`
    );
    summary.push(
      `Existing gaps (not blocking this PR): ${describe(existing)}.`
    );
  }
  if (blocking.length === 0 && existing.length === 0)
    summary.push('Every declared requirement is set.');
  return finish(blocking.length > 0 ? 1 : 0);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exitCode = await run();
}

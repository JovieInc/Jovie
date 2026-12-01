#!/usr/bin/env node
/**
 * Classify GitHub Actions cache restore outcomes for telemetry + save gating.
 *
 * actions/cache treats mid-download Azure egress/quota failures as a miss
 * (`cache-hit=false`, empty matched key) after logging
 * `Failed to restore: Egress is over the account limit.` Hosted #27458 Aff 7/8
 * hit the primary node_modules key (~559 MB), stalled at ~23%, then fell into
 * cold install + save of the same key. A prior lookup-only distinguishes
 * true misses from interrupted hits without buying capacity (JOV-16231 CI-96).
 */
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

function truthy(value) {
  return value === 'true' || value === '1';
}

function present(value) {
  return typeof value === 'string' && value.trim() !== '';
}

/**
 * @param {{
 *   lookupHit?: string,
 *   lookupMatched?: string,
 *   restoreHit?: string,
 *   restoreMatched?: string,
 *   lookupOutcome?: string,
 *   restoreOutcome?: string,
 * }} input
 */
export function classifyNodeModulesCacheRestore(input) {
  const lookupSkipped =
    input.lookupOutcome === 'skipped' ||
    input.lookupOutcome === '' ||
    input.lookupOutcome == null;
  const restoreSkipped =
    input.restoreOutcome === 'skipped' ||
    input.restoreOutcome === '' ||
    input.restoreOutcome == null;

  if (lookupSkipped && restoreSkipped) {
    return {
      class: 'skipped',
      saveEligible: false,
      reason: 'lookup_and_restore_skipped',
    };
  }

  if (truthy(input.restoreHit) && present(input.restoreMatched)) {
    return {
      class: 'hit',
      saveEligible: false,
      reason: 'exact_primary_restore',
    };
  }

  if (present(input.restoreMatched)) {
    return {
      class: 'partial',
      saveEligible: true,
      reason: 'restore_keys_tree',
    };
  }

  const lookupFound = truthy(input.lookupHit) || present(input.lookupMatched);

  if (lookupFound && !present(input.restoreMatched)) {
    return {
      class: 'interrupted',
      saveEligible: false,
      reason: 'lookup_found_restore_empty',
    };
  }

  return {
    class: 'miss',
    saveEligible: true,
    reason: 'lookup_and_restore_empty',
  };
}

function writeOutput(name, value) {
  const out = process.env.GITHUB_OUTPUT;
  if (!out) {
    process.stdout.write(`${name}=${value}\n`);
    return;
  }
  appendFileSync(out, `${name}=${value}\n`);
}

export function main(
  env = process.env,
  log = console.log.bind(console),
  warn = console.warn.bind(console)
) {
  const result = classifyNodeModulesCacheRestore({
    lookupHit: env.LOOKUP_HIT,
    lookupMatched: env.LOOKUP_MATCHED,
    restoreHit: env.RESTORE_HIT,
    restoreMatched: env.RESTORE_MATCHED,
    lookupOutcome: env.LOOKUP_OUTCOME,
    restoreOutcome: env.RESTORE_OUTCOME,
  });

  writeOutput('class', result.class);
  writeOutput('save_eligible', String(result.saveEligible));
  writeOutput('reason', result.reason);

  // Machine-parseable line for Summer egress-class detection.
  log(
    `cache-restore-class: backend=github-actions-cache class=${result.class} save_eligible=${result.saveEligible} reason=${result.reason}`
  );

  if (result.class === 'interrupted') {
    warn(
      'Node modules cache restore interrupted after a positive lookup (egress/quota/backend). Treating as infra failure, not a true miss; skipping package-cache save for this key.'
    );
  }

  return result;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main();
}

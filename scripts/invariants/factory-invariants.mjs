#!/usr/bin/env node
/**
 * JOV-INV-053: factory invariants fail closed on drift.
 * Wired into `pnpm invariants:check` (required PR Ready fan-in).
 * Shrink-only baselines cover cutovers that cannot land in one PR.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isAgentPullRequest } from '../lib/agent-pr-review.mjs';
import { REQUIRED_MERGE_STATUSES } from '../lib/merge-queue-guard.mjs';
import {
  collectHardLockErrors,
  INSTRUCTION_ALLOWLIST_PATH,
  isAllowlistedInstructionAuthor,
  isHardLockPath,
  isTestPath,
  listUnguardedInstructionWorkflows,
  readInstructionAllowlist,
} from './factory-hard-locks.mjs';

export const FACTORY_INVARIANT_ID = 'JOV-INV-053';
export const FACTORY_BASELINE_SCHEMA = 'jovie-factory-invariants-baseline/v1';
export {
  INSTRUCTION_ALLOWLIST_PATH,
  isAllowlistedInstructionAuthor,
  isHardLockPath,
  isTestPath,
  listUnguardedInstructionWorkflows,
  readInstructionAllowlist,
};

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** Current lock values. Each numeric ceiling only shrinks. */
export const FACTORY_BASELINE = Object.freeze({
  schema: FACTORY_BASELINE_SCHEMA,
  maxEntriesToMerge: 10,
  targetMaxEntriesToMerge: 3,
  requiredContexts: Object.freeze([...REQUIRED_MERGE_STATUSES]),
  spendCap: Object.freeze({
    hardCapUsd: 10,
    cutoffUsd: 8,
    alertUsd: 5,
  }),
  spendCapContinueOnErrorSteps: 2,
  crossFamilyApproveRequired: false,
  postMergeRedBlocksDeploy: false,
  unguardedInstructionWorkflows: Object.freeze(['lane-fix-relay.yml']),
});

export const AGENT_PROTECTED_GITHUB_PREFIX = '.github/';
export const FACTORY_CHECK_FILES = Object.freeze([
  'scripts/invariants/factory-invariants.mjs',
  'scripts/invariants/factory-invariants.test.mjs',
  'scripts/invariants/factory-hard-locks.mjs',
  INSTRUCTION_ALLOWLIST_PATH,
]);

const POST_MERGE_SUITES = Object.freeze([
  'marketing-heading-matrix-full.yml',
  'screenshots.yml',
  'visual-a11y.yml',
]);

function read(root, rel) {
  return readFileSync(join(root, rel), 'utf8');
}

function parseMaxEntriesToMerge(rulesetYaml) {
  const match = rulesetYaml.match(/max_entries_to_merge:\s*(\d+)/);
  return match ? Number(match[1]) : null;
}

function countSpendCapContinueOnError(releaseYaml) {
  const blocks = releaseYaml.split(
    /- name: Enforce Vercel on-demand spend cap/
  );
  let count = 0;
  for (const block of blocks.slice(1)) {
    const head = block.slice(0, 240);
    if (/continue-on-error:\s*true/.test(head)) count += 1;
  }
  return count;
}

export function isAgentProtectedPath(path) {
  return (
    path === '.github' ||
    path.startsWith(AGENT_PROTECTED_GITHUB_PREFIX) ||
    FACTORY_CHECK_FILES.includes(path)
  );
}

function reviewsFromEnv() {
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (!eventPath) return undefined;
  try {
    const event = JSON.parse(readFileSync(eventPath, 'utf8'));
    if (Array.isArray(event.reviews)) return event.reviews;
    if (event.review) return [event.review];
    return undefined;
  } catch {
    return undefined;
  }
}

/**
 * @param {object} registry
 * @param {object} [options]
 * @returns {string[]}
 */
export function validateFactoryInvariants(
  registry,
  {
    root = ROOT,
    baseline = FACTORY_BASELINE,
    rulesetYaml,
    releaseYaml,
    controllerYaml,
    sourceValidationYaml,
    spendPolicy,
    codeowners,
    changedPaths,
    deletedPaths = [],
    headRefName = '',
    authorLogin = '',
    existingProtectedPaths,
    reviews,
    allowlist,
    unguardedInstructionWorkflows,
    laneEventsSource,
    instructionAuthorSource,
  } = {}
) {
  const errors = [];
  const inv = registry?.invariants?.find(
    item => item.id === FACTORY_INVARIANT_ID
  );
  if (!inv || inv.lifecycle?.state !== 'adopted') {
    errors.push(`${FACTORY_INVARIANT_ID} missing or not adopted`);
    return errors;
  }

  const ruleset =
    rulesetYaml ?? read(root, '.github/rulesets/branch-protection.yml');
  const release =
    releaseYaml ?? read(root, '.github/workflows/production-release.yml');
  const controller =
    controllerYaml ?? read(root, '.github/workflows/production-controller.yml');
  const sourceValidation =
    sourceValidationYaml ??
    read(root, '.github/workflows/source-validation.yml');
  const policy =
    spendPolicy ??
    JSON.parse(read(root, '.github/vercel-on-demand-policy.json'));
  const owners = codeowners ?? read(root, '.github/CODEOWNERS');

  if (
    !/type:\s*'merge_queue'/.test(ruleset) &&
    !/type:\s*"merge_queue"/.test(ruleset)
  ) {
    errors.push(
      'single-writer: ruleset lock must keep the native merge_queue rule'
    );
  }
  if (!/bypass_actors:\s*\[\s*\]/.test(ruleset)) {
    errors.push('single-writer: ruleset lock must keep bypass_actors empty');
  }
  if (
    !/merge_method:\s*'SQUASH'/.test(ruleset) &&
    !/merge_method:\s*"SQUASH"/.test(ruleset)
  ) {
    errors.push('single-writer: merge queue must stay squash-only');
  }
  if (!/type:\s*'required_linear_history'/.test(ruleset)) {
    errors.push(
      'single-writer: ruleset lock must keep required_linear_history'
    );
  }

  const maxEntries = parseMaxEntriesToMerge(ruleset);
  if (maxEntries === null) {
    errors.push(
      'single-writer: max_entries_to_merge missing from ruleset lock'
    );
  } else if (maxEntries > baseline.maxEntriesToMerge) {
    errors.push(
      `single-writer: max_entries_to_merge ${maxEntries} exceeds shrink-only baseline ${baseline.maxEntriesToMerge}`
    );
  }

  for (const context of baseline.requiredContexts) {
    if (
      !ruleset.includes(`context: '${context}'`) &&
      !ruleset.includes(`context: "${context}"`)
    ) {
      errors.push(`required check removed from ruleset lock: ${context}`);
    }
  }

  if (!owners.includes('/.github/')) {
    errors.push('CODEOWNERS must keep /.github/ owned');
  }

  if (
    policy.hardCapUsd !== baseline.spendCap.hardCapUsd ||
    policy.cutoffUsd !== baseline.spendCap.cutoffUsd ||
    policy.alertUsd !== baseline.spendCap.alertUsd
  ) {
    errors.push(
      `spend-cap: policy amounts must stay hardCapUsd=${baseline.spendCap.hardCapUsd} cutoffUsd=${baseline.spendCap.cutoffUsd} alertUsd=${baseline.spendCap.alertUsd}`
    );
  }
  if (
    !(policy.cutoffUsd < policy.hardCapUsd) ||
    !(policy.alertUsd < policy.cutoffUsd)
  ) {
    errors.push(
      'spend-cap: cutoff must stay below hard cap and alert below cutoff'
    );
  }

  const continueOnError = countSpendCapContinueOnError(release);
  if (continueOnError > baseline.spendCapContinueOnErrorSteps) {
    errors.push(
      `spend-cap: continue-on-error spend-cap steps ${continueOnError} exceed shrink-only baseline ${baseline.spendCapContinueOnErrorSteps}`
    );
  }
  if (!release.includes('vercel-on-demand-ledger.mjs')) {
    errors.push(
      'spend-cap: production-release.yml must keep the on-demand ledger step'
    );
  }

  if (!controller.includes('Main Release Ready')) {
    errors.push(
      'post-merge: production controller must keep the Main Release Ready gate'
    );
  }
  if (baseline.postMergeRedBlocksDeploy) {
    for (const suite of POST_MERGE_SUITES) {
      if (!controller.includes(suite)) {
        errors.push(
          `post-merge: controller must refuse deploy when ${suite} is red`
        );
      }
    }
  }

  if (!sourceValidation.includes('scripts/agent-pr-review-gate.mjs')) {
    errors.push(
      'cross-family: source validation must keep the agent PR review gate'
    );
  }
  if (baseline.crossFamilyApproveRequired) {
    if (!/RUN_MODE:\s*enforce/.test(sourceValidation)) {
      errors.push(
        'cross-family: agent PR review gate must run in enforce mode'
      );
    }
    if (
      !ruleset.includes("context: 'Cross-Family Review Gate'") &&
      !ruleset.includes('context: "Cross-Family Review Gate"')
    ) {
      errors.push(
        'cross-family: ruleset lock must require Cross-Family Review Gate'
      );
    }
  }

  const agentPr = isAgentPullRequest({ headRefName, authorLogin });
  if (agentPr) {
    if (changedPaths === null) {
      errors.push(
        'path-guard: agent PR changed paths are unknown; refusing to skip the check-file guard'
      );
    } else if (!existingProtectedPaths) {
      errors.push(
        'path-guard: cannot read protected files on the base revision'
      );
    } else {
      for (const path of changedPaths ?? []) {
        if (!isAgentProtectedPath(path)) continue;
        const isGithub =
          path === '.github' || path.startsWith(AGENT_PROTECTED_GITHUB_PREFIX);
        const isFactoryCheck = FACTORY_CHECK_FILES.includes(path);
        if (isGithub || (isFactoryCheck && existingProtectedPaths.has(path))) {
          errors.push(
            `path-guard: agent-authored PRs cannot edit check file ${path}`
          );
        }
      }
    }
  }

  errors.push(
    ...collectHardLockErrors({
      root,
      baseline,
      allowlist,
      unguardedInstructionWorkflows,
      laneEventsSource,
      instructionAuthorSource,
      agentPr: agentPr && changedPaths !== null,
      changedPaths: changedPaths ?? [],
      deletedPaths,
      existingProtectedPaths,
      reviews,
    })
  );

  return errors;
}

function git(args, root) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 10_000,
    maxBuffer: 16 * 1024 * 1024,
  }).trim();
}

function mergeBase(root) {
  return git(
    ['merge-base', `origin/${process.env.GITHUB_BASE_REF || 'main'}`, 'HEAD'],
    root
  );
}

function changedPathsFromGit(root) {
  if (process.env.JOVIE_CHANGED_PATHS !== undefined) {
    return process.env.JOVIE_CHANGED_PATHS.split(/\r?\n/u).filter(Boolean);
  }
  try {
    return git(['diff', '--name-only', mergeBase(root), 'HEAD'], root)
      .split('\n')
      .filter(Boolean);
  } catch {
    return null;
  }
}

function deletedPathsFromGit(root) {
  if (process.env.JOVIE_DELETED_PATHS !== undefined) {
    return process.env.JOVIE_DELETED_PATHS.split(/\r?\n/u).filter(Boolean);
  }
  try {
    return git(
      ['diff', '--name-only', '--diff-filter=D', mergeBase(root), 'HEAD'],
      root
    )
      .split('\n')
      .filter(Boolean);
  } catch {
    return [];
  }
}

function existingProtectedPathsFromBase(root) {
  const existing = new Set();
  try {
    const listing = git(
      [
        'ls-tree',
        '-r',
        '--name-only',
        mergeBase(root),
        '--',
        '.github',
        ...FACTORY_CHECK_FILES,
      ],
      root
    );
    for (const path of listing.split('\n').filter(Boolean)) {
      if (isAgentProtectedPath(path)) existing.add(path);
    }
  } catch {
    return null;
  }
  return existing;
}

function headRefFromEnv(root) {
  if (process.env.GITHUB_HEAD_REF) return process.env.GITHUB_HEAD_REF;
  if (process.env.PR_HEAD_REF) return process.env.PR_HEAD_REF;
  try {
    return git(['rev-parse', '--abbrev-ref', 'HEAD'], root);
  } catch {
    return '';
  }
}

export function validateFactoryInvariantsFromCheckout(registry, root = ROOT) {
  const eventName = process.env.GITHUB_EVENT_NAME ?? '';
  const onPullRequest =
    eventName === 'pull_request' ||
    eventName === '' ||
    Boolean(process.env.GITHUB_HEAD_REF);
  return validateFactoryInvariants(registry, {
    root,
    changedPaths: onPullRequest ? changedPathsFromGit(root) : [],
    deletedPaths: onPullRequest ? deletedPathsFromGit(root) : [],
    headRefName: onPullRequest ? headRefFromEnv(root) : '',
    authorLogin: process.env.GITHUB_ACTOR ?? '',
    existingProtectedPaths: existingProtectedPathsFromBase(root),
    reviews: reviewsFromEnv(),
  });
}

function main() {
  const registry = readRegistryFromDisk();
  const errors = validateFactoryInvariantsFromCheckout(registry);
  if (errors.length) {
    console.error(`${FACTORY_INVARIANT_ID} failed:\n- ${errors.join('\n- ')}`);
    process.exitCode = 1;
    return;
  }
  console.log(`${FACTORY_INVARIANT_ID} factory invariants hold`);
}

function readRegistryFromDisk() {
  const rows = readFileSync(join(ROOT, 'canon/invariants.jsonl'), 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .map(line => JSON.parse(line));
  const [metadata, ...invariants] = rows;
  return { ...metadata, invariants };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main();
}

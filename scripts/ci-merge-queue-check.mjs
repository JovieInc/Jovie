#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { measureLandingBatchSizes } from './lib/merge-queue-batch-stats.mjs';
import {
  changelogGroupCollisionDecision,
  frontItemChurnDecision,
  MERGE_QUEUE_POLICY,
  MERGE_QUEUE_REPO_PATHS,
  unmergeableEjectDecision,
  unmergeableReenqueueDecision,
  validateLiveMergeQueueRuleset,
  validateMergeQueueRepoConfig,
  validateNativeDrainQueueLabelIsolation,
} from './lib/merge-queue-guard.mjs';
import {
  buildChangelogCollisionInventory,
  changelogCollisionDrainDecision,
} from './lib/pre-land-changelog.mjs';
import { reportRulesetDrift } from './lib/ruleset-drift-report.mjs';
import { DEFAULT_MERGE_QUEUE_BACKEND } from './merge-queue-backend.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..');

function configuredBackend() {
  // Match the live repository variable/ruleset for bare local and CI callers.
  const backend =
    process.env.MERGE_QUEUE_BACKEND?.trim() || DEFAULT_MERGE_QUEUE_BACKEND;
  if (backend !== 'native') {
    throw new Error(`Unknown MERGE_QUEUE_BACKEND: ${backend}`);
  }
  return /** @type {'native'} */ (backend);
}

function readRepoFile(relativePath) {
  return readFileSync(resolve(REPO_ROOT, relativePath), 'utf8');
}

function loadLiveRuleset() {
  try {
    const json = execFileSync(
      'gh',
      ['api', `repos/JovieInc/Jovie/rulesets/${MERGE_QUEUE_POLICY.rulesetId}`],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          GH_FORCE_TTY: '0',
          NO_COLOR: '1',
          FORCE_COLOR: '0',
        },
      }
    );
    return JSON.parse(json);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { error: reason };
  }
}

function printPolicySummary() {
  console.log(`${configuredBackend()} merge-queue policy (source-of-record):`);
  for (const [key, value] of Object.entries(MERGE_QUEUE_POLICY)) {
    console.log(`  ${key}: ${JSON.stringify(value)}`);
  }
}

function runValidate({
  checkLive = false,
  allowUnavailableBypassActors = false,
} = {}) {
  const backend = configuredBackend();
  const branchProtectionYaml = readRepoFile(
    MERGE_QUEUE_REPO_PATHS.branchProtection
  );
  const ciWorkflowYaml = readRepoFile(MERGE_QUEUE_REPO_PATHS.ciWorkflow);
  const autoenrollExists = existsSync(
    resolve(REPO_ROOT, MERGE_QUEUE_REPO_PATHS.autoenrollWorkflow)
  );
  const drainScript = readRepoFile(MERGE_QUEUE_REPO_PATHS.drainScript);
  const repoValidation = validateMergeQueueRepoConfig({
    backend,
    branchProtectionYaml,
    ciWorkflowYaml,
  });
  const drainLabelIsolation =
    validateNativeDrainQueueLabelIsolation(drainScript);

  if (repoValidation.warnings.length > 0) {
    console.warn('Merge queue repo-config warnings:');
    for (const warning of repoValidation.warnings) {
      console.warn(`- ${warning}`);
    }
  }

  if (!repoValidation.ok || autoenrollExists || !drainLabelIsolation.ok) {
    if (!repoValidation.ok) {
      console.error('Merge queue repo-config validation failed:');
      for (const error of repoValidation.errors) {
        console.error(`- ${error}`);
      }
    }
    if (autoenrollExists) {
      console.error('Retired Auto-Enroll workflow must stay absent');
    }
    if (!drainLabelIsolation.ok) {
      console.error('Native drain label-isolation validation failed:');
      for (const error of drainLabelIsolation.errors) {
        console.error(`- ${error}`);
      }
    }
    process.exitCode = 1;
    return;
  }

  console.log(
    `Repo config OK — required aggregates: ${repoValidation.contexts.join(', ')}`
  );
  console.log('Retired Auto-Enroll workflow absent');
  console.log('Native drain OK — no legacy merge-queue label dependency');

  if (!checkLive) {
    return;
  }

  const live = loadLiveRuleset();
  if (live.error) {
    console.error(`Live GitHub ruleset verification failed: ${live.error}`);
    reportRulesetDrift([`live ruleset unreadable: ${live.error}`], {
      rulesetId: MERGE_QUEUE_POLICY.rulesetId,
    });
    process.exitCode = 1;
    return;
  }

  const liveValidation = validateLiveMergeQueueRuleset(live, {
    backend,
    allowUnavailableBypassActors,
  });
  if (!liveValidation.ok) {
    console.error('Live GitHub ruleset validation failed:');
    for (const error of liveValidation.errors) {
      console.error(`- ${error}`);
    }
    reportRulesetDrift(liveValidation.errors, {
      rulesetId: MERGE_QUEUE_POLICY.rulesetId,
    });
    process.exitCode = 1;
    return;
  }

  if (!liveValidation.bypassActorsVisible) {
    console.log(
      '::warning title=Ruleset bypass actors unverified::GitHub omitted bypass_actors for this token (needs ruleset edit access); bypass-actor parity was not checked'
    );
  }

  console.log(
    `Live ruleset OK — required aggregates: ${liveValidation.contexts.join(', ')}`
  );
}

async function main() {
  const command = process.argv[2];

  switch (command) {
    case 'validate':
      runValidate({ checkLive: false });
      break;
    case 'verify':
      runValidate({
        checkLive: true,
        allowUnavailableBypassActors: process.argv
          .slice(3)
          .includes('--allow-unavailable-bypass-actors'),
      });
      break;
    case 'policy':
      printPolicySummary();
      break;
    case 'max-queue-depth':
      console.log(String(MERGE_QUEUE_POLICY.maxQueueDepth));
      break;
    case 'front-churn': {
      // Read-only churn decision for the drain controller (JOV-5030). Recent
      // merge_group runs arrive via MERGE_GROUP_RUNS_JSON; any parse/argument
      // problem degrades to action 'unknown' (never 'block') so a controller
      // mutation can never fire on unproven evidence.
      const args = Object.fromEntries(
        process.argv
          .slice(3)
          .map(arg => /^--([^=]+)=(.*)$/.exec(arg))
          .filter(Boolean)
          .map(([, key, value]) => [key, value])
      );
      let mergeGroupRuns = null;
      try {
        const parsed = JSON.parse(process.env.MERGE_GROUP_RUNS_JSON ?? 'null');
        if (Array.isArray(parsed)) mergeGroupRuns = parsed;
      } catch {
        mergeGroupRuns = null;
      }
      const decision = frontItemChurnDecision({
        prNumber: Number(args.pr),
        currentBaseSha: String(args.base ?? '').toLowerCase(),
        headCommittedAt: args['head-committed-at'] ?? null,
        mergeGroupRuns,
        observedAt: new Date().toISOString(),
      });
      console.log(JSON.stringify(decision));
      break;
    }
    case 'unmergeable-eject': {
      let input = {};
      try {
        input = JSON.parse(process.env.UNMERGEABLE_EJECT_JSON ?? '{}');
      } catch {
        input = {};
      }
      console.log(JSON.stringify(unmergeableEjectDecision(input)));
      break;
    }
    case 'unmergeable-reenqueue': {
      let input = {};
      try {
        input = JSON.parse(process.env.UNMERGEABLE_REENQUEUE_JSON ?? '{}');
      } catch {
        input = {};
      }
      console.log(JSON.stringify(unmergeableReenqueueDecision(input)));
      break;
    }
    case 'changelog-collision': {
      let input = {};
      try {
        input = JSON.parse(process.env.CHANGELOG_COLLISION_JSON ?? '{}');
      } catch {
        input = {};
      }
      console.log(JSON.stringify(changelogGroupCollisionDecision(input)));
      break;
    }
    case 'changelog-inventory': {
      let input = {};
      try {
        input = JSON.parse(process.env.CHANGELOG_COLLISION_JSON ?? '{}');
      } catch {
        input = {};
      }
      console.log(JSON.stringify(buildChangelogCollisionInventory(input)));
      break;
    }
    case 'changelog-drain': {
      let input = {};
      try {
        input = JSON.parse(process.env.CHANGELOG_COLLISION_JSON ?? '{}');
      } catch {
        input = {};
      }
      console.log(JSON.stringify(changelogCollisionDrainDecision(input)));
      break;
    }
    case 'batch-stats': {
      let commits = [];
      try {
        commits = JSON.parse(
          process.env.MERGE_QUEUE_BATCH_COMMITS_JSON ?? '[]'
        );
      } catch {
        commits = [];
      }
      if (!Array.isArray(commits)) {
        console.error('MERGE_QUEUE_BATCH_COMMITS_JSON must be an array');
        process.exitCode = 1;
        break;
      }
      console.log(JSON.stringify(measureLandingBatchSizes(commits)));
      break;
    }
    default:
      console.error(
        'Usage: node scripts/ci-merge-queue-check.mjs <validate|verify|policy|max-queue-depth|front-churn|unmergeable-eject|unmergeable-reenqueue|changelog-collision|changelog-inventory|changelog-drain|batch-stats>'
      );
      process.exitCode = 1;
  }
}

main();

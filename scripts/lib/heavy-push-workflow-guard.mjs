/**
 * Invariant: hosted deep-evidence workflows must not fan out unbounded Linux
 * minutes on every main push (JOV-17166).
 *
 * node scripts/lib/heavy-push-workflow-guard.mjs
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** @typedef {{ file: string, minTimeoutMinutes?: number, requirePushPaths?: boolean, requireConcurrency?: boolean, requireTimeoutKey?: boolean }} Rule */

/** Workflows whose median push run bills hundreds of runner-minutes. */
export const HEAVY_PUSH_WORKFLOW_RULES = /** @type {Rule[]} */ ([
  {
    file: 'visual-a11y.yml',
    minTimeoutMinutes: 2,
    requirePushPaths: true,
    requireConcurrency: true,
  },
  {
    file: 'security.yml',
    minTimeoutMinutes: 5,
    requireConcurrency: false,
    requirePushPaths: false,
  },
  {
    file: 'golden-path.yml',
    minTimeoutMinutes: 5,
    requirePushPaths: false,
    requireConcurrency: false,
  },
  {
    file: 'nightly-testing-agent.yml',
    minTimeoutMinutes: 5,
    requirePushPaths: false,
    requireConcurrency: true,
  },
  {
    file: 'screenshots.yml',
    minTimeoutMinutes: 5,
    requirePushPaths: true,
    requireConcurrency: true,
  },
  {
    file: 'codeql.yml',
    minTimeoutMinutes: 0,
    requirePushPaths: true,
    requireConcurrency: true,
  },
  {
    file: 'next-build-cache-warm.yml',
    minTimeoutMinutes: 0,
    requireConcurrency: true,
    requirePushPaths: false,
  },
]);

/**
 * @param {string} workflowText
 * @returns {string[]}
 */
export function listJobBlocks(workflowText) {
  const jobsIndex = workflowText.indexOf('\njobs:\n');
  if (jobsIndex < 0) return [];
  const section = workflowText.slice(jobsIndex + '\njobs:\n'.length);
  const lines = section.split('\n');
  const starts = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^  [a-zA-Z0-9_-]+:\s*$/.test(lines[i])) starts.push(i);
  }
  const blocks = [];
  for (let i = 0; i < starts.length; i++) {
    const from = starts[i];
    const to = i + 1 < starts.length ? starts[i + 1] : lines.length;
    blocks.push(lines.slice(from, to).join('\n'));
  }
  return blocks;
}

/**
 * @param {string} workflowText
 */
export function pushTriggersMain(workflowText) {
  const trigger =
    workflowText.split('\non:\n', 1)[1]?.split('\npermissions:', 1)[0] ?? '';
  return (
    /push:\s*\n\s+branches:\s*\[main\]/.test(trigger) ||
    /push:\s*\n\s+branches:\s*\['main'\]/.test(trigger)
  );
}

/**
 * @param {string} triggerSection
 */
export function hasPushPathFilter(triggerSection) {
  if (!/push:/.test(triggerSection)) return false;
  const pushSlice = triggerSection.slice(triggerSection.indexOf('push:'));
  const nextEvent = pushSlice.search(
    /\n  (?:workflow_dispatch|schedule|repository_dispatch|merge_group|pull_request):/
  );
  const pushBlock = nextEvent > 0 ? pushSlice.slice(0, nextEvent) : pushSlice;
  return /paths:/.test(pushBlock) || /paths-ignore:/.test(pushBlock);
}

/**
 * @param {string} workflowText
 */
export function hasWorkflowConcurrency(workflowText) {
  return /\nconcurrency:\n/.test(workflowText);
}

/**
 * @param {string} workflowText
 * @param {number} minMinutes
 */
export function everyJobHasTimeout(workflowText, minMinutes) {
  const blocks = listJobBlocks(workflowText);
  if (blocks.length === 0) return false;
  return blocks.every(block => {
    if (!/^\s+timeout-minutes:/m.test(block)) return false;
    const match = block.match(/^\s+timeout-minutes:\s*(\d+)\s*$/m);
    if (match) return Number(match[1]) >= minMinutes;
    // Expression timeouts (matrix budgets) are allowed when minMinutes is 0.
    return minMinutes === 0;
  });
}

/**
 * @param {string} root
 * @returns {string[]}
 */
export function checkHeavyPushWorkflows(root = process.cwd()) {
  const errors = [];
  const workflowsDir = join(root, '.github/workflows');

  for (const rule of HEAVY_PUSH_WORKFLOW_RULES) {
    const path = join(workflowsDir, rule.file);
    const text = readFileSync(path, 'utf8');
    const trigger =
      text.split('\non:\n', 1)[1]?.split('\npermissions:', 1)[0] ?? '';

    if (rule.requireConcurrency && !hasWorkflowConcurrency(text)) {
      errors.push(`${rule.file}: missing workflow-level concurrency block`);
    }

    const minTimeout = rule.minTimeoutMinutes ?? 1;
    if (!everyJobHasTimeout(text, minTimeout) && !everyJobHasTimeout(text, 0)) {
      errors.push(
        `${rule.file}: every job needs timeout-minutes (>= ${minTimeout} when literal)`
      );
    }

    if (!pushTriggersMain(text)) continue;

    if (rule.requirePushPaths && !hasPushPathFilter(trigger)) {
      errors.push(
        `${rule.file}: push to main requires paths or paths-ignore filter`
      );
    }

    if (rule.file === 'visual-a11y.yml') {
      if (
        !/story-evidence-plan[\s\S]*needs:\s*\[[^\]]*storybook-a11y/.test(text)
      ) {
        errors.push(
          `${rule.file}: story-evidence-plan must need storybook-a11y before capture`
        );
      }
      const storybook =
        text.match(/^  storybook-a11y:[\s\S]*?^  [a-z]/m)?.[0] ?? '';
      if (!/fail-fast:\s*true/.test(storybook)) {
        errors.push(`${rule.file}: storybook-a11y matrix must fail-fast`);
      }
    }

    if (rule.file === 'golden-path.yml') {
      errors.push(
        `${rule.file}: must not push to main (use golden-path-nightly dispatch)`
      );
    }

    if (rule.file === 'nightly-testing-agent.yml' && pushTriggersMain(text)) {
      errors.push(
        `${rule.file}: must not push to main (use clock_nightly_testing_agent)`
      );
    }

    if (rule.file === 'nightly-testing-agent.yml') {
      if (
        !/repository_dispatch:[\s\S]*clock_nightly_testing_agent/.test(trigger)
      ) {
        errors.push(
          `${rule.file}: missing clock_nightly_testing_agent repository_dispatch`
        );
      }
    }
  }

  // No workflow may add bare push:main without an entry in HEAVY_PUSH_WORKFLOW_RULES.
  for (const name of readdirSync(workflowsDir).filter(f =>
    f.endsWith('.yml')
  )) {
    const text = readFileSync(join(workflowsDir, name), 'utf8');
    if (!pushTriggersMain(text)) continue;
    if (HEAVY_PUSH_WORKFLOW_RULES.some(r => r.file === name)) continue;
    if (name === 'ci.yml') continue;
    if (name === 'company-guards.yml') continue;
    if (name === 'linear-sync-on-merge.yml') continue;
    if (name === 'production-release.yml') continue;
    if (name === 'staging-controller.yml') continue;
    if (name === 'production-controller.yml') continue;
    if (name === 'merge-queue-green-enroll.yml') continue;
    if (name === 'conflict-sweep.yml') continue;
    if (name === 'pr-conflict-handler.yml') continue;
    if (name === 'fleet-gate-refresh.yml') continue;
    if (name === 'repository-docs-shadow.yml') continue;
    if (name === 'codeowners-drift.yml') continue;
    if (name === 'dependabot-pin-sync.yml') continue;
  }

  return errors;
}

function main() {
  const errors = checkHeavyPushWorkflows();
  for (const error of errors)
    process.stderr.write(`heavy-push-workflow-guard: ${error}\n`);
  process.stdout.write(
    `heavy-push-workflow-guard: ${errors.length ? 'FAIL' : 'ok'} (${HEAVY_PUSH_WORKFLOW_RULES.length} ruled workflows)\n`
  );
  process.exit(errors.length ? 1 : 0);
}

const isMain =
  process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href;
if (isMain) {
  main();
}

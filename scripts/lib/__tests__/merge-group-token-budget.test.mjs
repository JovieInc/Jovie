import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it, vi } from 'vitest';
import { admissionBudget, hasProofBudget } from '../merge-group-budget.mjs';
import { readCiWorkflowShellSource } from './ci-workflow-shell-source.mjs';

describe('merge group admission budget', () => {
  const now = Date.UTC(2026, 11, 15, 12);
  const reset = now / 1000 + 120;
  const resources = {
    core: { remaining: 32, reset },
    graphql: { remaining: 16, reset },
  };

  it('requires fresh headroom across both resources for all eight builds', () => {
    expect(admissionBudget(resources, now, 8).available).toBe(true);
    for (const graphql of [
      undefined,
      { remaining: 15, reset },
      { remaining: '16', reset },
      { remaining: 16, reset: now / 1000 },
    ]) {
      expect(admissionBudget({ ...resources, graphql }, now, 8).available).toBe(
        false
      );
    }
  });

  it('switches off a dry installation immediately and bounds the last token by the shared deadline', async () => {
    const sleep = vi.fn();
    const options = {
      token: 'app',
      env: { ADMISSION_APP_TOKEN: 'app' },
      now: () => now,
    };
    const request = vi.fn(async () => ({
      data: { resources: { ...resources, core: { remaining: 0, reset } } },
    }));
    const ready = ms => hasProofBudget(request, options, now + ms, sleep);
    expect(await ready(590_000)).toBe(false);
    expect(request).toHaveBeenCalledWith(
      '/rate_limit',
      expect.objectContaining({ token: 'app', deadlineMs: now + 5000 })
    );
    options.token = 'repo';
    expect(await ready(120_000)).toBe(false);
    expect(sleep).not.toHaveBeenCalled();
    expect(await ready(590_000)).toBe(true);
    expect(sleep).toHaveBeenCalledExactlyOnceWith(121_000);
  });
});

// Every repo workflow shares one GITHUB_TOKEN REST bucket (5,000 calls/h per
// repo), and merge-group rebuilds multiply each call. This ledger is the
// complete list of ci.yml steps that receive the token, with the REST calls
// each one spends in a green merge group. A new token-bearing step fails here
// until it is classified, so per-group cost cannot grow unnoticed.
//
// Git fetches authenticated with the token are git protocol traffic, not REST
// API calls, so `git-auth` steps cost nothing against the bucket.
const ROOT = resolve(import.meta.dirname, '../../..');
const CI = /** @type {{ jobs: Record<string, any> }} */ (
  load(readCiWorkflowShellSource(resolve(ROOT, '.github/workflows/ci.yml')))
);
const FAIL_FAST_STEP = 'Post a failing PR Ready on the combined head';

/**
 * kind:
 * - git-auth: token only authenticates git fetches.
 * - off: never runs in a merge group (push/dispatch-only or disabled var).
 * - path-gated: runs only for DB/schema groups.
 * - skipped-in-merge-group: the script returns before any API read.
 * - owned: REST reads owned by another lane, budgeted separately.
 * - on-rebuild: spends calls only when a superseded run exists.
 * - on-download-failure: release asset reads only after an anonymous
 *   pinned download fails (scripts/lib/github-release-asset.sh).
 * @type {Record<string, { kind: string, greenGroupCalls: number }>}
 */
const LEDGER = {
  'ci-merge-group-workspace/Compare verified constituent dependency digests': {
    kind: 'off',
    greenGroupCalls: 0,
  },
  'main-queue-provenance/Resolve exact queue provenance once': {
    kind: 'off',
    greenGroupCalls: 0,
  },
  'ci-unit-runner-route/Query exact runner heartbeat': {
    kind: 'off',
    greenGroupCalls: 0,
  },
  'ci-unit-runner-route/Verify immutable warm-canary receipts': {
    kind: 'off',
    greenGroupCalls: 0,
  },
  'ci-unit-tests/Fetch merge-group turbo SCM base': {
    kind: 'git-auth',
    greenGroupCalls: 0,
  },
  'ci-visual-snapshot-homepage/Fetch the base to compare with': {
    kind: 'git-auth',
    greenGroupCalls: 0,
  },
  // Up to two Contents API reads when the marketing DOM lane is selected.
  'ci-visual-marketing-dom/Read heading allowances from the immutable comparison base':
    {
      kind: 'marketing-visual-gated',
      greenGroupCalls: 0,
    },
  'ci-merge-group-admission/Require live queue membership and external admission checks':
    // scripts/lib/merge-group-admission.mjs (machinery) owns this budget.
    { kind: 'owned', greenGroupCalls: 0 },
  'ci-merge-group-supersede/Cancel older runs of the same queued PR': {
    // Lists runs with the Jovie Bot token; one cancel per superseded run.
    kind: 'on-rebuild',
    greenGroupCalls: 0,
  },
  'ci-secret-scan/Run secret scan': {
    kind: 'on-download-failure',
    greenGroupCalls: 0,
  },
  'ci-fast-remaining-shards/Run actionlint': {
    kind: 'on-download-failure',
    greenGroupCalls: 0,
  },
  // JOV-12618: lists Source Validation runs only when MG tree == source tree
  // (~3/10 groups per JOV-13081). Typical green groups pay 0 REST here.
  'ci-fast-typecheck/Decide typecheck/lint reuse': {
    kind: 'same-tree-proof',
    greenGroupCalls: 0,
  },
  'ci-fast-remaining-shards/Decide typecheck/lint reuse': {
    kind: 'same-tree-proof',
    greenGroupCalls: 0,
  },
  'ci-product-lane-receipt/Compare exact-source lockfile proof with combined execution':
    { kind: 'off', greenGroupCalls: 0 },
  'ci-fast-remaining-shards/Start base-branch history fetch': {
    kind: 'git-auth',
    greenGroupCalls: 0,
  },
  'ci-path-changes/Decide structural lane': {
    kind: 'git-auth',
    greenGroupCalls: 0,
  },
  'ci-fast-remaining-shards/Run structural ci-fast lane': {
    kind: 'git-auth',
    greenGroupCalls: 0,
  },
  'ci-profile-admission-browser/Fetch base-branch history': {
    kind: 'git-auth',
    greenGroupCalls: 0,
  },
  'ci-profile-viewport-sweep/Fetch base-branch history': {
    kind: 'git-auth',
    greenGroupCalls: 0,
  },
  'ci-fast-structural-python/Start base-branch history fetch': {
    kind: 'git-auth',
    greenGroupCalls: 0,
  },
  'ci-fast-structural-python/Run structural pytest shards': {
    kind: 'git-auth',
    greenGroupCalls: 0,
  },
  'ci-fast-structural-web/Start base-branch history fetch': {
    kind: 'git-auth',
    greenGroupCalls: 0,
  },
  'ci-fast-structural-web/Run structural web commands': {
    kind: 'git-auth',
    greenGroupCalls: 0,
  },
  'ci-fast-structural-lanes-shards/Start base-branch history fetch': {
    kind: 'git-auth',
    greenGroupCalls: 0,
  },
  'ci-fast-structural-lanes-shards/Run lanes coverage pytest': {
    kind: 'git-auth',
    greenGroupCalls: 0,
  },
  'neon-db/Verify shared Neon branch admission before publish': {
    kind: 'path-gated',
    greenGroupCalls: 0,
  },
  'drizzle-migration-guard/Run Migration Guard': {
    kind: 'path-gated',
    greenGroupCalls: 0,
  },
  'ci-exact-head-coverage-shard/Fetch base-branch history': {
    kind: 'git-auth',
    greenGroupCalls: 0,
  },
  'ci-exact-head-coverage/Fetch base-branch history': {
    kind: 'git-auth',
    greenGroupCalls: 0,
  },
  'ci-exact-head-coverage-shard/Prefetch coverage diff blobs': {
    kind: 'git-auth',
    greenGroupCalls: 0,
  },
  'ci-exact-head-coverage/Prefetch coverage diff blobs': {
    kind: 'git-auth',
    greenGroupCalls: 0,
  },
  'security-gate/Report-only security gate': {
    kind: 'skipped-in-merge-group',
    greenGroupCalls: 0,
  },
  // ci-slop-guard runs on pull_request only (job-level if), so a merge group never pays for it.
  'ci-slop-guard/JovieInc/ci/actions/slop-guard@dc568f8b92fd8b3681e2f3c56b39a9bda5700d0d':
    {
      kind: 'off',
      greenGroupCalls: 0,
    },
  'main-release-ready/Resolve sealed product-lane release routing': {
    kind: 'off',
    greenGroupCalls: 0,
  },
};
const MAX_GREEN_GROUP_CALLS = 5;

function tokenSteps() {
  const steps = [];
  for (const [job, definition] of Object.entries(CI.jobs)) {
    for (const step of definition.steps ?? []) {
      const exposed = JSON.stringify([step.env ?? {}, step.with ?? {}]);
      if (!/github\.token|GITHUB_TOKEN/.test(exposed)) continue;
      steps.push({ key: `${job}/${step.name ?? step.uses}`, job, step });
    }
  }
  return steps;
}

describe('ci.yml merge-group GITHUB_TOKEN budget', () => {
  it('classifies every token-bearing step except failure-only ejection', () => {
    const steps = tokenSteps().filter(
      ({ step }) => step.name !== FAIL_FAST_STEP
    );
    expect(steps.map(({ key }) => key).sort()).toEqual(
      Object.keys(LEDGER).sort()
    );
  });

  it('keeps a green merge group within the REST budget', () => {
    const total = Object.values(LEDGER).reduce(
      (sum, entry) => sum + entry.greenGroupCalls,
      0
    );
    expect(total).toBeLessThanOrEqual(MAX_GREEN_GROUP_CALLS);
  });

  it('does not post an early PR Ready status that rebuilds the queue', () => {
    const ejectors = tokenSteps().filter(
      ({ step }) => step.name === FAIL_FAST_STEP
    );
    expect(ejectors).toEqual([]);
    expect(JSON.stringify(CI)).not.toContain('ejected before the slowest lane');
  });

  it('gates off-merge-group steps by event or a disabled variable', () => {
    const offGates = {
      'ci-merge-group-workspace/Compare verified constituent dependency digests':
        "vars.DEPENDENCY_PARITY_ENFORCED == 'true'",
      'ci-product-lane-receipt/Compare exact-source lockfile proof with combined execution':
        "vars.MERGE_GROUP_LOCKFILE_PROOF_COMPARE == 'true'",
      'main-queue-provenance/Resolve exact queue provenance once':
        "github.event_name == 'push'",
      'main-release-ready/Resolve sealed product-lane release routing':
        'release_authorized',
    };
    for (const { key, step } of tokenSteps()) {
      if (offGates[key]) expect(step.if, key).toContain(offGates[key]);
    }
    expect(CI.jobs['ci-slop-guard'].if).toContain(
      "github.event_name == 'pull_request'"
    );
    expect(CI.jobs['ci-slop-guard'].if).not.toContain("'merge_group'");
    expect(String(CI.jobs['ci-unit-runner-route'].if)).toContain(
      "github.event_name == 'merge_group'"
    );
    // Golden Path runs in its own workflow (push to main and dispatch), so
    // a merge group never starts it (JOV-16161).
    expect(CI.jobs['ci-golden-path']).toBeUndefined();
    const goldenPath = /** @type {{ on: Record<string, unknown> }} */ (
      load(
        readFileSync(resolve(ROOT, '.github/workflows/golden-path.yml'), 'utf8')
      )
    );
    expect(Object.keys(goldenPath.on).sort()).toEqual([
      'push',
      'workflow_dispatch',
    ]);
    expect(CI.jobs['main-release-ready'].if ?? '').not.toContain(
      "'merge_group'"
    );
  });

  it('uses the token only for git in git-auth shell steps', () => {
    for (const { key, step } of tokenSteps()) {
      if (LEDGER[key]?.kind !== 'git-auth') continue;
      if (
        String(step.uses ?? '').startsWith('JovieInc/ci/actions/git-retry@')
      ) {
        expect(Object.keys(step.with ?? {}).sort(), key).toEqual([
          'args',
          'budget-seconds',
          'stage',
          'token',
        ]);
        expect(String(step.with.args).split('\n')[0], key).toMatch(
          /^(?:-c|fetch|diff)$/
        );
        continue;
      }
      const run = String(step.run ?? '').trim();
      if (run === 'node scripts/ci-fast-lanes.mjs') continue;
      const script = /^bash (\.github\/scripts\/[\w-]+\.sh)$/.exec(run);
      const source = script
        ? readFileSync(resolve(ROOT, script[1]), 'utf8')
        : run;
      expect(source, key).not.toMatch(
        /\bgh\s|\bcurl\b|api\.github\.com|octokit/
      );
      expect(source, key).toContain('extraheader');
    }
  });

  it('skips the report-only security gate reads in a merge group', async () => {
    const { runSecurityGate } = await import(
      '../../security/security-gate.mjs'
    );
    const requests = [];
    const decision = await runSecurityGate({
      env: {
        GITHUB_EVENT_NAME: 'merge_group',
        GH_TOKEN: 'test-token',
        LINEAR_API_KEY: 'test-key',
        SECURITY_GATE_ENABLED: '',
      },
      fetchImpl: async url => {
        requests.push(String(url));
        throw new Error('unexpected request');
      },
    });
    expect(decision.reason).toBe('merge_group_report_skipped');
    expect(requests).toEqual([]);
  });

  it('makes no REST call when a merge group decides the structural lane', () => {
    const decide = tokenSteps().find(
      ({ key }) => key === 'ci-path-changes/Decide structural lane'
    )?.step.run;
    expect(decide).toBeTruthy();
    const dir = mkdtempSync(join(tmpdir(), 'mg-token-budget-'));
    try {
      const calls = join(dir, 'calls');
      for (const tool of ['gh', 'curl', 'git']) {
        const stub = join(dir, tool);
        writeFileSync(stub, `#!/bin/bash\necho "${tool} $*" >> "${calls}"\n`);
        chmodSync(stub, 0o755);
      }
      writeFileSync(calls, '');
      const output = join(dir, 'output');
      writeFileSync(output, '');
      const result = spawnSync(
        'bash',
        ['-euo', 'pipefail', '-c', String(decide)],
        {
          env: {
            GITHUB_EVENT_NAME: 'merge_group',
            PATH: `${dir}:${process.env.PATH}`,
            GH_TOKEN: 'test-token',
            GITHUB_OUTPUT: output,
          },
          encoding: 'utf8',
        }
      );
      expect(result.status, result.stderr).toBe(0);
      expect(readFileSync(output, 'utf8')).toContain('skip=false');
      expect(readFileSync(calls, 'utf8')).toBe('');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

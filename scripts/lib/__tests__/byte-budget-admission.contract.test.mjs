import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BYTE_BUDGET_STEP,
  decideByteBudgetAdmission,
  fetchCommitObjects,
  holdFailedChecksReenroll,
  measureAdmission,
  projectionFromListing,
} from '../byte-budget-admission.mjs';
import {
  COMBINED_TREE_BUDGET_MESSAGE,
  rearmBudgetIo,
  suppressByteBudgetRearms,
} from '../byte-budget-rearm.mjs';
import { HYGIENE_LIMITS } from '../repo-hygiene-limits.mjs';
import {
  hideBlobSizes,
  localGithub,
} from './byte-budget-admission-fixtures.mjs';

const MAX = HYGIENE_LIMITS.maxTrackedBytes;
// main at d88e3847, re-measured 2026-12-22: 784 bytes of headroom.
const MAIN_BYTES = 207_617_264;
const HEAD = 'a'.repeat(40);
const BASE = 'b'.repeat(40);
const BLOB = 'c'.repeat(40);
const TREE = 'd'.repeat(40);
const REMOVED_AT = '2026-12-22T12:39:40Z';
const COMMITTED_AT = '2026-12-22T12:20:00Z';

function sizeRun(failedSteps, createdAt = '2026-12-22T12:38:00Z') {
  return {
    id: 157652259960,
    path: '.github/workflows/pr-size-guard.yml',
    workflow_id: 299199506,
    event: 'merge_group',
    status: 'completed',
    conclusion: 'failure',
    created_at: createdAt,
    head_branch: `gh-readonly-queue/main/pr-29435-${'e'.repeat(40)}`,
    failedSteps,
  };
}

function ioFor(run, measure) {
  return {
    listSizeGuardRuns: async () => (run ? [run] : []),
    listJobs: async () => [
      {
        conclusion: 'failure',
        steps: (run?.failedSteps ?? []).map(name => ({
          name,
          conclusion: 'failure',
        })),
      },
    ],
    measure,
  };
}

const rejection = {
  removalReason: 'failed_checks',
  prNumber: 29435,
  headSha: HEAD,
  baseSha: BASE,
  since: COMMITTED_AT,
  removedAt: REMOVED_AT,
};

describe('byte-budget admission hold', () => {
  it('keeps jovie#29435 out while main plus the PR exceeds, then admits after main shrinks', async () => {
    const over = {
      readable: true,
      bytes: MAIN_BYTES + 926,
      delta: 926,
      maxTrackedBytes: MAX,
    };
    expect(decideByteBudgetAdmission(over)).toMatchObject({
      action: 'block',
      reason: 'combined-tree-budget',
      bytes: MAIN_BYTES + 926,
      delta: 926,
    });
    expect(MAIN_BYTES + 926).toBeGreaterThan(MAX);
    const blocked = await holdFailedChecksReenroll(
      rejection,
      ioFor(sizeRun([BYTE_BUDGET_STEP]), async () => over)
    );
    expect(blocked.action).toBe('block');

    const shrunkMain = MAIN_BYTES - 2_000;
    const fits = {
      readable: true,
      bytes: shrunkMain + 926,
      delta: 926,
      maxTrackedBytes: MAX,
    };
    expect(fits.bytes).toBeLessThanOrEqual(MAX);
    const released = await holdFailedChecksReenroll(
      rejection,
      ioFor(sizeRun([BYTE_BUDGET_STEP]), async () => fits)
    );
    expect(released).toMatchObject({ action: 'allow', reason: 'fits' });
  });

  it('never holds a PR that shrinks the tree, even when the merged tree is still over', async () => {
    const shrink = {
      readable: true,
      bytes: MAX + 50,
      delta: -1_000,
      maxTrackedBytes: MAX,
    };
    expect(decideByteBudgetAdmission(shrink)).toMatchObject({
      action: 'allow',
      reason: 'shrinks-tree',
    });
    const calls = [];
    const verdict = await holdFailedChecksReenroll(
      rejection,
      ioFor(sizeRun([BYTE_BUDGET_STEP]), async () => {
        calls.push('measure');
        return shrink;
      })
    );
    expect(verdict.reason).toBe('shrinks-tree');
    expect(calls).toEqual(['measure']);
  });

  it("keeps today's re-enroll when the size cannot be read, and does not echo the failure", async () => {
    const secret = 'x-access-token:super-secret-value';
    const verdict = await holdFailedChecksReenroll(
      rejection,
      ioFor(sizeRun([BYTE_BUDGET_STEP]), async () => {
        throw new Error(`fetch failed ${secret}`);
      })
    );
    expect(verdict).toEqual({
      action: 'allow',
      reason: 'size-unreadable:measure-failed',
    });
    expect(JSON.stringify(verdict)).not.toContain('super-secret');

    const unreadable = await holdFailedChecksReenroll(
      rejection,
      ioFor(sizeRun([BYTE_BUDGET_STEP]), async () => ({
        readable: false,
        reason: 'fetch-timeout',
      }))
    );
    expect(unreadable).toEqual({
      action: 'allow',
      reason: 'size-unreadable:fetch-timeout',
    });
  });

  it('does not change timeout, infrastructure, or workflow-load re-enroll', async () => {
    const measure = async () => {
      throw new Error('measure must not run');
    };
    expect(
      await holdFailedChecksReenroll(
        { ...rejection, removalReason: 'checks_timed_out' },
        ioFor(sizeRun([BYTE_BUDGET_STEP]), measure)
      )
    ).toMatchObject({ action: 'allow', reason: 'not-a-failed-checks-removal' });
    expect(
      await holdFailedChecksReenroll(
        rejection,
        ioFor(sizeRun(['Checkout']), measure)
      )
    ).toMatchObject({
      action: 'allow',
      reason: 'not-a-byte-budget-rejection',
    });
    expect(
      await holdFailedChecksReenroll(
        rejection,
        ioFor(sizeRun(['Require combined-head workflows to load']), measure)
      )
    ).toMatchObject({
      action: 'allow',
      reason: 'not-a-byte-budget-rejection',
    });
    expect(
      await holdFailedChecksReenroll(rejection, {
        listSizeGuardRuns: async () => {
          throw new Error('api down');
        },
        listJobs: measure,
        measure,
      })
    ).toEqual({ action: 'allow', reason: 'size-unreadable:runs-unavailable' });
  });

  it('counts a filled listing with the same parser the merge group uses', () => {
    const basePayload = {
      sha: TREE,
      truncated: false,
      tree: [
        { mode: '100644', path: 'a.txt', sha: BLOB, size: 10, type: 'blob' },
      ],
    };
    const over = projectionFromListing({
      basePayload,
      mergedListing: [
        { mode: '100644', path: 'a.txt', sha: BLOB, type: 'blob' },
        {
          mode: '100644',
          path: 'b.txt',
          sha: 'f'.repeat(40),
          type: 'blob',
        },
      ],
      mergedTreeSha: '1'.repeat(40),
      sizeBySha: new Map([
        [BLOB, 10],
        ['f'.repeat(40), 5],
      ]),
      maxTrackedBytes: 14,
    });
    expect(over).toEqual({
      readable: true,
      bytes: 15,
      baseBytes: 10,
      delta: 5,
      maxTrackedBytes: 14,
    });
    expect(decideByteBudgetAdmission(over).action).toBe('block');
    const shrink = projectionFromListing({
      basePayload,
      mergedListing: [],
      mergedTreeSha: '2'.repeat(40),
      sizeBySha: new Map(),
      maxTrackedBytes: 14,
    });
    expect(shrink.delta).toBe(-10);
    expect(decideByteBudgetAdmission(shrink).reason).toBe('shrinks-tree');
    expect(
      projectionFromListing({
        basePayload: { ...basePayload, truncated: true },
        mergedListing: [],
        mergedTreeSha: TREE,
        sizeBySha: new Map(),
      }).reason
    ).toBe('tree-truncated');
  });

  it('fills blob sizes the partial clone cannot see, and never holds a shrink', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'byte-budget-'));
    const git = args =>
      execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
    try {
      git(['init', '-q', '-b', 'main']);
      git(['config', 'user.email', 'budget@example.invalid']);
      git(['config', 'user.name', 'Budget']);
      writeFileSync(join(cwd, 'keep.txt'), 'base');
      git(['add', 'keep.txt']);
      git(['-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', 'base']);
      const baseSha = git(['rev-parse', 'HEAD']).trim();
      git(['checkout', '-q', '-b', 'pr']);
      writeFileSync(join(cwd, 'add.txt'), 'hello');
      git(['add', 'add.txt']);
      git(['-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', 'add']);
      const headSha = git(['rev-parse', 'HEAD']).trim();
      const added = await measureAdmission({
        ...localGithub(git, baseSha, headSha),
        cwd,
        token: 'present',
        baseSha,
        headSha,
        execFile: hideBlobSizes(),
        maxTrackedBytes: 8,
      });
      expect(added).toMatchObject({ readable: true, bytes: 9, delta: 5 });
      expect(decideByteBudgetAdmission(added).action).toBe('block');
      writeFileSync(join(cwd, 'keep.txt'), '');
      git(['add', 'keep.txt']);
      git(['rm', '-q', 'add.txt']);
      git(['-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', 'shrink']);
      const shrunkSha = git(['rev-parse', 'HEAD']).trim();
      const shrunk = await measureAdmission({
        ...localGithub(git, baseSha, shrunkSha),
        cwd,
        token: 'present',
        baseSha,
        headSha: shrunkSha,
        execFile: hideBlobSizes(),
        maxTrackedBytes: 1,
      });
      expect(shrunk.delta).toBeLessThan(0);
      expect(decideByteBudgetAdmission(shrunk).reason).toBe('shrinks-tree');
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('drops a fetch error that contains the token', () => {
    const token = 'ghs_super-secret-token';
    const verdict = fetchCommitObjects({
      cwd: '/tmp',
      token,
      shas: [HEAD, BASE, '9'.repeat(40)],
      execFile: () => {
        const error = new Error(
          `git -c http.extraheader=AUTHORIZATION: basic ${token} failed`
        );
        error.killed = false;
        throw error;
      },
    });
    expect(verdict).toEqual({ ok: false, reason: 'fetch-failed' });
    expect(JSON.stringify(verdict)).not.toContain(token);
    expect(JSON.stringify(verdict)).not.toContain('AUTHORIZATION');
  });
});

describe('victim rearm does not put a budget rejection back', () => {
  const rearm = {
    action: 'rearm',
    prNumber: 29453,
    headSha: HEAD,
    classification: 'base-branch',
  };
  const over = {
    isBudgetFailure: () => true,
    measure: () => ({
      readable: true,
      bytes: MAIN_BYTES + 926,
      delta: 926,
      maxTrackedBytes: MAX,
    }),
  };

  it('skips the rearm while the projection is over, and keeps a shrink', () => {
    expect(suppressByteBudgetRearms([rearm], over)[0]).toMatchObject({
      action: 'skip',
      reason: 'combined-tree-budget',
    });
    expect(
      suppressByteBudgetRearms([rearm], {
        isBudgetFailure: () => true,
        measure: () => ({
          readable: true,
          bytes: MAX + 10,
          delta: -20,
          maxTrackedBytes: MAX,
        }),
      })[0].action
    ).toBe('rearm');
  });

  it("leaves timeouts and other failures on today's rearm path", () => {
    expect(
      suppressByteBudgetRearms([rearm], {
        isBudgetFailure: () => false,
        measure: () => {
          throw new Error('must not measure');
        },
      })[0].action
    ).toBe('rearm');
    const secret = 'ghs_super-secret-token';
    const kept = suppressByteBudgetRearms([rearm], {
      isBudgetFailure: () => {
        throw new Error(`authorization ${secret}`);
      },
      measure: () => {
        throw new Error('must not measure');
      },
    });
    expect(kept[0].action).toBe('rearm');
    expect(JSON.stringify(kept)).not.toContain(secret);
  });

  it('recognises the annotation that rearmed #29453 and ignores a workflow-load failure', () => {
    const budget =
      '207621974 bytes of tracked regular files exceeds the 207618048-byte combined-tree budget';
    expect(COMBINED_TREE_BUDGET_MESSAGE.test(budget)).toBe(true);
    const calls = [];
    const io = rearmBudgetIo({
      repository: 'JovieInc/Jovie',
      runId: 51059623143,
      cwd: '/tmp',
      token: 'present',
      execFile: (_cmd, args) => {
        calls.push(args.join(' '));
        if (String(args).includes('/jobs')) {
          return JSON.stringify([
            {
              conclusion: 'failure',
              check_run_url:
                'https://api.github.com/repos/JovieInc/Jovie/check-runs/157652259960',
            },
          ]);
        }
        return JSON.stringify([budget]);
      },
    });
    expect(io.isBudgetFailure()).toBe(true);
    expect(calls.join('\n')).not.toContain('present');
    const other = rearmBudgetIo({
      repository: 'JovieInc/Jovie',
      runId: 1,
      cwd: '/tmp',
      token: 'present',
      execFile: () =>
        JSON.stringify(['Require combined-head workflows to load']),
    });
    expect(other.isBudgetFailure()).toBe(false);
  });
});

describe('green enroll wires the byte-budget hold', () => {
  const workflow = readFileSync(
    resolve(
      import.meta.dirname,
      '../../../.github/workflows/merge-queue-green-enroll.yml'
    ),
    'utf8'
  );
  const enroll = workflow.slice(
    workflow.indexOf('\n  enroll:'),
    workflow.indexOf('\n  dequeue-draft:')
  );

  it('measures before ejection re-enroll and checks the module out', () => {
    const holdAt = enroll.indexOf('byteBudget.holdFailedChecksReenroll(');
    const applyAt = enroll.indexOf("reason: 'ejection-reenroll'");
    expect(holdAt).toBeGreaterThan(0);
    expect(applyAt).toBeGreaterThan(holdAt);
    expect(enroll).toContain("removalReason === 'failed_checks'");
    expect(enroll).toContain('scripts/lib/byte-budget-admission.mjs');
    for (const path of [
      'scripts/lib/byte-budget-admission.mjs',
      'scripts/lib/projected-tree-budget.mjs',
      'scripts/lib/merge-group-member-policy.mjs',
      'scripts/lib/pr-size-exclusions.mjs',
      'scripts/lib/pr-size-guard-policy.mjs',
      'scripts/lib/repo-hygiene-limits.mjs',
    ]) {
      expect(enroll).toContain(path);
    }
    expect(enroll).toContain(
      'GIT_FETCH_TOKEN: ${{ steps.app-token.outputs.token }}'
    );
    expect(enroll).not.toContain('permission-merge-queues:');
    expect(workflow).not.toContain('maxTrackedBytes:');
    const rearmJob = workflow.slice(
      workflow.indexOf('\n  rearm-green-victims:')
    );
    expect(rearmJob).toContain('scripts/lib/byte-budget-rearm.mjs');
    expect(rearmJob).toContain('scripts/lib/byte-budget-admission.mjs');
    const rearmScript = readFileSync(
      resolve(
        import.meta.dirname,
        '../../../scripts/merge-group-victim-rearm.mjs'
      ),
      'utf8'
    );
    expect(rearmScript).toContain('suppressByteBudgetRearms(');
    expect(rearmScript).toContain('planVictimRearms({');
  });
});

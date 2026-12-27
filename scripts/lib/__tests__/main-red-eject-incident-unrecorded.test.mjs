// Regression for 2026-12-22 17:28-17:58Z: repository Issues were disabled, so
// the stuck-head incident write returned HTTP 410 and Main Red Eject crashed on
// every wake before it dequeued the UNMERGEABLE head (#29455) while every merge
// group stacked behind it failed. Records now live in Linear (JOV-16268) and are
// best-effort: the dequeue still runs, and the run ends red when nothing was recorded.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubLinear } from './helpers/linear-fake.mjs';

const ghCalls = [];
const backendCalls = [];
const okJson = value => ({
  code: 0,
  stdout: JSON.stringify(value),
  stderr: '',
});
const ISSUES_DISABLED = {
  code: 1,
  stdout: '',
  stderr: 'gh: Issues has been disabled in this repository. (HTTP 410)',
};

const NOW = Date.parse('2026-12-22T17:56:00Z');
const HEAD_PR = 29455;
const PR_ID = 'PR_kwDO_native_pr';
const ENTRY_ID = 'MQE_kwDO_native_entry';
const HEAD = 'c'.repeat(40);

const prState = overrides => ({
  id: PR_ID,
  number: HEAD_PR,
  state: 'OPEN',
  isDraft: false,
  baseRefName: 'main',
  headRefOid: HEAD,
  labels: { nodes: [] },
  isInMergeQueue: false,
  mergeQueueEntry: null,
  autoMergeRequest: null,
  ...overrides,
});
const queuedEntry = {
  id: ENTRY_ID,
  state: 'UNMERGEABLE',
  position: 1,
  enqueuedAt: '2026-12-22T16:12:35Z',
};

let markerFn;
let linear;

vi.mock('../../../packages/api-client/gh.ts', () => ({
  runGh: vi.fn(async args => {
    const line = args.join(' ');
    ghCalls.push(line);
    if (line.includes('mergeQueue(branch:'))
      return okJson({
        data: {
          repository: {
            mergeQueue: {
              entries: {
                nodes: [
                  {
                    ...queuedEntry,
                    pullRequest: {
                      number: HEAD_PR,
                      headRefOid: HEAD,
                      labels: { nodes: [] },
                    },
                  },
                ],
              },
            },
          },
        },
      });
    if (
      line.includes(`/issues/${HEAD_PR}/comments`) &&
      !line.includes('-X POST')
    )
      return okJson([
        {
          body: markerFn({
            queueEntryId: ENTRY_ID,
            headRefOid: HEAD,
            unmergeableSince: new Date(NOW - 30 * 60_000).toISOString(),
          }),
        },
      ]);
    if (line.includes('/issues -f') || line.includes('issues -f title='))
      return ISSUES_DISABLED;
    if (line.includes('-X POST')) return okJson({});
    if (line.includes('workflow run')) return okJson('');
    return { code: 1, stdout: '', stderr: `unrouted gh call: ${line}` };
  }),
}));

vi.mock('node:child_process', async importOriginal => {
  const actual = /** @type {typeof import('node:child_process')} */ (
    await importOriginal()
  );
  const states = [];
  return {
    ...actual,
    spawnSync: vi.fn((_command, args) => {
      const line = args.join(' ');
      backendCalls.push(line);
      let result = { code: 1, stdout: '', stderr: `unrouted: ${line}` };
      if (line.includes('MergeQueueNativeMutationActor'))
        result = okJson({ data: { viewer: { login: 'jovie-bot[bot]' } } });
      else if (line.includes('MergeQueuePullRequestState')) {
        if (states.length === 0)
          states.push(
            prState({ isInMergeQueue: true, mergeQueueEntry: queuedEntry }),
            prState({})
          );
        result = okJson({
          data: { repository: { pullRequest: states.shift() } },
        });
      } else if (line.includes('DequeuePullRequest'))
        result = okJson({ data: {} });
      return {
        status: result.code,
        stdout: result.stdout,
        stderr: result.stderr,
      };
    }),
  };
});

const { stuckHead } = await import('../../main-red-eject.mjs');
markerFn = (await import('../main-red-eject.mjs')).marker;

beforeEach(() => {
  ghCalls.length = 0;
  backendCalls.length = 0;
  vi.stubEnv('GH_TOKEN', 'installation-token');
  vi.stubEnv('GITHUB_REPOSITORY', 'JovieInc/Jovie');
  linear = stubLinear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('stuck-head dequeue when incident records cannot be written', () => {
  it('dequeues a head stuck past the alert threshold although records cannot be written, and still fails the run', async () => {
    linear.down = true;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const before = process.exitCode;
    try {
      const out = await stuckHead({ doApply: true, now: NOW });
      expect(out).toMatchObject({ dequeued: true, stuck: true });
      expect(
        backendCalls.some(line => line.includes('DequeuePullRequest'))
      ).toBe(true);
      expect(process.exitCode).toBe(1);
      expect(error.mock.calls.map(call => String(call[0]))).toEqual(
        expect.arrayContaining([
          expect.stringContaining(
            `::error::incident-unrecorded: queue-head-stuck:${HEAD_PR}`
          ),
          expect.stringContaining(
            `::error::incident-unrecorded: unmergeable:${HEAD_PR}`
          ),
        ])
      );
    } finally {
      process.exitCode = before;
      error.mockRestore();
    }
  });

  it('records both incidents in Linear while GitHub Issues are disabled, and the run passes', async () => {
    const before = process.exitCode;
    try {
      const out = await stuckHead({ doApply: true, now: NOW });
      expect(out).toMatchObject({ dequeued: true });
      expect(linear.issues.map(issue => issue.title).sort()).toEqual([
        expect.stringMatching(
          /^queue head #29455 UNMERGEABLE .*\(main-red-incident:unmergeable:29455\)$/
        ),
        expect.stringMatching(
          /^queue head #29455 stuck .*\(main-red-incident:queue-head-stuck:29455\)$/
        ),
      ]);
      expect(ghCalls.filter(line => /\/issues -f/.test(line))).toEqual([]);
      expect(process.exitCode).toBeUndefined();
    } finally {
      process.exitCode = before;
    }
  });
});

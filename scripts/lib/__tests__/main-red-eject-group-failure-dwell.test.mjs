// Replays #29411 on 2026-12-22 (JOV-17305). Its merge group's PR Ready went red
// at 18:56:23Z. The dwell used to start at the ejector's first sighting (the
// 19:00:44 clock wake), so the dequeue waited for the next clock tick (19:12)
// while ten groups stacked on the red head. Now the group failure starts the
// dwell, and the CI wake from the next failed group (#29412, 19:01:44Z) frees
// it. Every other stuck-head safeguard is unchanged.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { marker } from '../main-red-eject.mjs';
import {
  earliestSince,
  groupFailureSince,
} from '../main-red-eject-group-failure.mjs';
import { stubLinear } from './helpers/linear-fake.mjs';

const backendCalls = [];
const ghCalls = [];
const okJson = value => ({
  code: 0,
  stdout: JSON.stringify(value),
  stderr: '',
});

const HEAD_PR = 29411;
const PR_ID = 'PR_kwDO_29411';
const ENTRY_ID = 'MQE_kwDO_29411';
const HEAD = '3812503c'.padEnd(40, '0');
const GROUP_SHA = 'a'.repeat(40);
const ENQUEUED = '2026-12-22T18:38:00Z';
const PR_READY_RED = '2026-12-22T18:56:23Z';
const at = iso => Date.parse(iso);
const RED_ISO = '2026-12-22T18:56:23.000Z';

let checkRuns = [];
let comments = [];
let groupRuns = [];
const holds = [];

const entry = {
  id: ENTRY_ID,
  state: 'UNMERGEABLE',
  position: 1,
  enqueuedAt: ENQUEUED,
};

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
                    ...entry,
                    headCommit: { oid: GROUP_SHA },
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
    if (line.includes(`runs?event=merge_group&head_sha=${GROUP_SHA}`))
      return okJson({ workflow_runs: groupRuns });
    if (line.includes(`commits/${GROUP_SHA}/check-runs`))
      return okJson({ check_runs: checkRuns });
    if (
      line.includes(`/issues/${HEAD_PR}/comments`) &&
      !line.includes('-X POST')
    )
      return okJson(comments);
    if (line.includes('-X POST')) return okJson({ number: 1 });
    if (line.includes('workflow run')) return okJson('');
    return { code: 1, stdout: '', stderr: `unrouted gh call: ${line}` };
  }),
}));

vi.mock('node:child_process', async importOriginal => {
  const actual = /** @type {typeof import('node:child_process')} */ (
    await importOriginal()
  );
  let states = [];
  return {
    ...actual,
    execFileSync: vi.fn((_command, args) => {
      const event = JSON.parse(readFileSync(args[2], 'utf8'));
      holds.push({ run: event.workflow_run.id, args, before: ghCalls.length });
      if (event.workflow_run.id === 13) throw new Error('hold write failed');
      return '{"statusWritten":true}';
    }),
    spawnSync: vi.fn((_command, args) => {
      const line = args.join(' ');
      backendCalls.push(line);
      let result = { code: 1, stdout: '', stderr: `unrouted: ${line}` };
      if (line.includes('MergeQueueNativeMutationActor'))
        result = okJson({ data: { viewer: { login: 'jovie-bot[bot]' } } });
      else if (line.includes('MergeQueuePullRequestState')) {
        if (states.length === 0)
          states = [
            {
              id: PR_ID,
              number: HEAD_PR,
              state: 'OPEN',
              isDraft: false,
              baseRefName: 'main',
              headRefOid: HEAD,
              labels: { nodes: [] },
              isInMergeQueue: true,
              mergeQueueEntry: entry,
              autoMergeRequest: null,
            },
            {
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
            },
          ];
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

const prReadyRed = {
  id: 2,
  name: 'PR Ready',
  conclusion: 'failure',
  completed_at: PR_READY_RED,
};
const dequeued = () =>
  backendCalls.some(line => line.includes('DequeuePullRequest'));
const observationPosted = () =>
  ghCalls.some(
    line =>
      line.includes('-X POST') &&
      line.includes(`/issues/${HEAD_PR}/comments`) &&
      line.includes('dequeuing if it stays so')
  );

beforeEach(() => {
  backendCalls.length = 0;
  ghCalls.length = 0;
  checkRuns = [];
  comments = [];
  groupRuns = [];
  holds.length = 0;
  vi.stubEnv('GH_TOKEN', 'installation-token');
  vi.stubEnv('GITHUB_REPOSITORY', 'JovieInc/Jovie');
  stubLinear();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('#29411 replay: the group failure starts the UNMERGEABLE dwell', () => {
  it('19:00:44 clock wake: 4.4 min after the group went red, records the sighting and waits', async () => {
    checkRuns = [prReadyRed];
    const out = await stuckHead({
      doApply: true,
      now: at('2026-12-22T19:00:44Z'),
    });
    expect(out).toMatchObject({
      stuck: false,
      since: RED_ISO,
      recorded: true,
    });
    expect(observationPosted()).toBe(true);
    expect(dequeued()).toBe(false);
  });

  it('19:02:05 CI wake (#29412 group failed 19:01:44): dequeues the red head without the sighting comment', async () => {
    checkRuns = [prReadyRed];
    const out = await stuckHead({
      doApply: true,
      now: at('2026-12-22T19:02:05Z'),
    });
    expect(out).toMatchObject({
      stuck: true,
      dequeued: true,
      since: RED_ISO,
    });
    expect(dequeued()).toBe(true);
  });

  it('before the change, the same wake waited on the 19:00:44 sighting (1.4 min of dwell)', async () => {
    comments = [
      {
        body: marker({
          queueEntryId: ENTRY_ID,
          headRefOid: HEAD,
          unmergeableSince: '2026-12-22T19:00:44.000Z',
        }),
      },
    ];
    const out = await stuckHead({
      doApply: true,
      now: at('2026-12-22T19:02:05Z'),
    });
    expect(out).toMatchObject({ stuck: false });
    expect(dequeued()).toBe(false);
  });

  it('ignores a red PR Ready from before this queue entry was enqueued', async () => {
    checkRuns = [{ ...prReadyRed, completed_at: '2026-12-22T18:20:00Z' }];
    const out = await stuckHead({
      doApply: true,
      now: at('2026-12-22T19:02:05Z'),
    });
    expect(out).toMatchObject({ stuck: false, recorded: true });
    expect(dequeued()).toBe(false);
  });

  it('falls back to the first sighting when the check-run read fails', async () => {
    checkRuns = /** @type {any} */ (null);
    const warn = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const out = await stuckHead({
        doApply: true,
        now: at('2026-12-22T19:02:05Z'),
      });
      expect(out).toMatchObject({ stuck: false, recorded: true });
      expect(dequeued()).toBe(false);
    } finally {
      warn.mockRestore();
    }
  });
});

describe('#29647 replay: an unmergeable removal records the failure hold (JOV-18041)', () => {
  const failed = { id: 12, status: 'completed', conclusion: 'failure' };
  const remove = () => {
    checkRuns = [prReadyRed];
    return stuckHead({ doApply: true, now: at('2026-12-22T19:02:05Z') });
  };

  it('replays the hold for the group run before Green Enroll is dispatched', async () => {
    groupRuns = [
      failed,
      { id: 11, status: 'completed', conclusion: 'success' },
    ];
    expect(await remove()).toMatchObject({ dequeued: true });
    expect(holds).toHaveLength(1);
    expect(holds[0].run).toBe(12);
    expect(holds[0].args[0]).toMatch(/merge-group-failure-hold\.mjs$/);
    expect(holds[0].args[3]).toBe('--own-failure-only');
    const enroll = ghCalls.findIndex(line =>
      line.includes('merge-queue-green-enroll.yml')
    );
    expect(enroll).toBeGreaterThanOrEqual(holds[0].before);
  });

  it.each([
    ['a real conflict with no group run', []],
    ['a green rerun', [failed, { ...failed, id: 13, conclusion: 'success' }]],
    ['a timed-out run', [{ ...failed, conclusion: 'timed_out' }]],
  ])('writes no hold for %s', async (_label, runs) => {
    groupRuns = runs;
    expect(await remove()).toMatchObject({ dequeued: true });
    expect(holds).toHaveLength(0);
  });

  it('warns and finishes the removal when the hold cannot be written', async () => {
    groupRuns = [{ ...failed, id: 13 }];
    const warn = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(await remove()).toMatchObject({ dequeued: true });
      expect(warn.mock.calls.join()).toContain('eject-hold-unrecorded: #29411');
    } finally {
      warn.mockRestore();
    }
  });
});

describe('groupFailureSince', () => {
  const head = { enqueuedAt: ENQUEUED };
  const now = at('2026-12-22T19:02:05Z');

  it('uses the latest PR Ready run: a green rerun clears the failure', () => {
    expect(
      groupFailureSince(
        [
          prReadyRed,
          {
            id: 3,
            name: 'PR Ready',
            conclusion: 'success',
            completed_at: '2026-12-22T18:58:00Z',
          },
        ],
        head,
        now
      )
    ).toBeNull();
  });

  it('ignores other checks, pending runs and future timestamps', () => {
    expect(
      groupFailureSince([{ ...prReadyRed, name: 'ci-fast' }], head, now)
    ).toBeNull();
    expect(
      groupFailureSince([{ ...prReadyRed, conclusion: null }], head, now)
    ).toBeNull();
    expect(
      groupFailureSince(
        [{ ...prReadyRed, completed_at: '2026-12-22T19:30:00Z' }],
        head,
        now
      )
    ).toBeNull();
    expect(
      groupFailureSince([{ ...prReadyRed, name: 'CI / PR Ready' }], head, now)
    ).toBe(RED_ISO);
  });

  it('earliestSince picks the earliest valid instant', () => {
    expect(earliestSince(undefined, null)).toBeNull();
    expect(earliestSince('2026-12-22T19:00:44Z', PR_READY_RED)).toBe(
      '2026-12-22T18:56:23.000Z'
    );
  });
});

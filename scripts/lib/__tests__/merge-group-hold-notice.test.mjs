import { describe, expect, it, vi } from 'vitest';
import {
  applyMergeGroupFailure,
  FAILURE_HOLD_CONTEXT,
} from '../../merge-group-failure-hold.mjs';
import {
  holdNoticeBody,
  holdNoticePosted,
  ownerFailureLine,
  ownerFailureNotice,
  recordHoldNotice,
} from '../merge-group-hold-notice.mjs';

const REPOSITORY = 'JovieInc/Jovie';
const BASE = 'c'.repeat(40);
const HEAD = '61d51deff3f623f1358278f6c88747479789aa77';
const RUN_ID = 51442935225;
const JOB = 'ci-fast (remaining shard 2/3)';
const LINE =
  'apps/web/components/features/dashboard/tasks/TaskSectionedList.tsx: 1 untagged "releases" string(s), baseline 0. Move segment copy into the tagged registry or make it neutral.';
const LOG = [
  'ci-fast (remaining shard 2/3)\tUNKNOWN STEP\t2026-12-23T21:40:16.1933389Z Segment words in in-app copy must come from the tagged registry (apps/web/lib/creator/segment-registry.ts).',
  `ci-fast (remaining shard 2/3)\tUNKNOWN STEP\t2026-12-23T21:40:16.1933389Z ${LINE}`,
  'ci-fast (remaining shard 2/3)\tUNKNOWN STEP\t2026-12-23T21:40:16.1934624Z [source-guards] segment-language: exit 1; duration_ms=301',
  'ci-fast (remaining shard 2/3)\tUNKNOWN STEP\t2026-12-23T21:40:16.1937873Z ##[error]segment-language failed (exit 1); read its output above.',
  'ci-fast (remaining shard 2/3)\tUNKNOWN STEP\t2026-12-23T21:40:16.1939160Z Process completed with exit code 1.',
].join('\n');
const jobs = [
  { name: JOB, conclusion: 'failure', id: 158966167700 },
  { name: 'ci-fast', conclusion: 'failure', id: 158970314970 },
  { name: 'Product Lane Receipt', conclusion: 'failure', id: 158972287608 },
  { name: 'PR Ready', conclusion: 'failure', id: 158972664058 },
];

describe('silent hold reaches the owner once (jovie#29585)', () => {
  it('keeps the finding, not the wrapper that says to read the output above', () => {
    expect(ownerFailureLine(LOG)).toBe(LINE);
    expect(ownerFailureNotice({ jobs, log: LOG })).toEqual({
      job: JOB,
      line: LINE,
    });
    expect(
      ownerFailureLine(
        '##[error]segment-language failed (exit 1); read its output above.'
      )
    ).toBe('');
  });

  it('posts one hold comment when GitHub has already removed the failed head', async () => {
    const notice = ownerFailureNotice({ jobs, log: LOG });
    const posted = [];
    const io = {
      writeStatus: vi.fn(),
      readPullRequest: vi.fn(async () => ({
        id: 'PR_29585',
        state: 'OPEN',
        headRefOid: HEAD,
        isInMergeQueue: false,
        mergeQueueEntry: null,
        autoMergeRequest: null,
      })),
      dequeuePullRequest: vi.fn(),
      disableAutoMerge: vi.fn(),
      recordDequeue: vi.fn(),
      recordHold: vi.fn(async data => {
        posted.push(holdNoticeBody(data));
        return { posted: true };
      }),
    };
    const input = {
      repository: REPOSITORY,
      run: {
        id: RUN_ID,
        workflow_id: 178737329,
        run_attempt: 1,
        event: 'merge_group',
        status: 'completed',
        conclusion: 'failure',
        path: '.github/workflows/ci.yml',
        head_branch: `gh-readonly-queue/main/pr-29585-${BASE}`,
        head_sha: 'd'.repeat(40),
        created_at: '2026-12-23T21:30:00Z',
        html_url: `https://github.com/JovieInc/Jovie/actions/runs/${RUN_ID}`,
        repository: { full_name: REPOSITORY },
        head_repository: { full_name: REPOSITORY },
      },
      timeline: [
        { __typename: 'PullRequestCommit', commit: { oid: HEAD } },
        {
          __typename: 'AddedToMergeQueueEvent',
          createdAt: '2026-12-23T21:20:00Z',
        },
        {
          __typename: 'RemovedFromMergeQueueEvent',
          createdAt: '2026-12-23T21:44:00Z',
          reason: 'failed_checks',
        },
      ],
      failedSteps: ['Await ci-fast lanes'],
      statuses: [],
      ownerNotice: notice,
    };
    const first = await applyMergeGroupFailure(input, io);
    expect(first.statusWritten).toBe(true);
    expect('holdNotified' in first && first.holdNotified).toBe(true);
    expect(io.recordDequeue).not.toHaveBeenCalled();
    expect(io.dequeuePullRequest).not.toHaveBeenCalled();
    expect(posted).toHaveLength(1);
    expect(posted[0]).toContain('Held: head 61d51deff3f6');
    expect(posted[0]).toContain(`Failing job: ${JOB}`);
    expect(posted[0]).toContain(LINE);
    expect(posted[0]).toContain('will not re-enter the queue');
    const again = await applyMergeGroupFailure(
      {
        ...input,
        statuses: [
          {
            context: FAILURE_HOLD_CONTEXT,
            state: 'success',
            description: `class=unclassified;n=1;run=${RUN_ID};try=1`,
            target_url: `https://github.com/JovieInc/Jovie/actions/runs/${RUN_ID}`,
            creator: { login: 'jovie-bot[bot]', type: 'Bot' },
          },
        ],
      },
      {
        ...io,
        recordHold: vi.fn(async data => {
          expect(holdNoticePosted(posted, data.head)).toBe(true);
          return { posted: false };
        }),
      }
    );
    expect(again.statusWritten).toBe(false);
    expect('holdNotified' in again && again.holdNotified).toBe(false);
    expect(posted).toHaveLength(1);
  });

  it('does not post a second comment when the marker is already on the PR', async () => {
    const body = holdNoticeBody({
      head: HEAD,
      job: JOB,
      line: LINE,
      runId: RUN_ID,
    });
    const runGh = vi.fn();
    const result = await recordHoldNotice(
      {
        repository: REPOSITORY,
        number: 29585,
        head: HEAD,
        job: JOB,
        line: LINE,
        runId: RUN_ID,
      },
      { run: runGh, listComments: async () => [body] }
    );
    expect(result).toEqual({ posted: false });
    expect(runGh).not.toHaveBeenCalled();
  });
});

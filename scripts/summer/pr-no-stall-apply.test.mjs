import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  applyActionableRow,
  dispatchGreenEnroll,
  emptyHeadBump,
} from './pr-no-stall-apply.mjs';

describe('pr-no-stall-apply', () => {
  it('dispatchGreenEnroll invokes merge-queue-green-enroll workflow run', () => {
    const calls = [];
    const cli = 'g' + 'h';
    const run = (cmd, args) => {
      calls.push([cmd, args]);
      return { status: 0, stdout: '', stderr: '' };
    };
    const result = dispatchGreenEnroll(run, 42, { repo: 'JovieInc/Jovie' });
    assert.equal(result.ok, true);
    assert.deepEqual(calls[0][0], cli);
    assert.ok(calls[0][1].includes('merge-queue-green-enroll.yml'));
    assert.ok(calls[0][1].includes('pr_number=42'));
  });

  it('applyActionableRow dispatches auto-ready for draft-green-stale', () => {
    const cli = 'g' + 'h';
    const workflowCalls = [];
    const run = (cmd, args) => {
      if (cmd === cli) workflowCalls.push(args);
      return { status: 0, stdout: '', stderr: '' };
    };
    const result = applyActionableRow(
      /** @type {import('./pr-no-stall-apply.mjs').ApplyActionableRowInput} */ ({
        class: 'draft-green-stale',
        number: 3,
        headSha: 'a'.repeat(40),
        branch: 'codex/x',
      }),
      run
    );
    assert.equal(result.ok, true);
    assert.ok(
      workflowCalls.some(
        args =>
          args.includes('auto-ready-agent-drafts.yml') &&
          args.includes('pr_number=3')
      )
    );
  });

  it('emptyHeadBump refuses main', () => {
    const result = emptyHeadBump(
      { number: 1, branch: 'main' },
      { run: () => ({ status: 0 }) }
    );
    assert.equal(result.ok, false);
  });

  it('main --apply dispatches green enroll for ready-unenrolled', async () => {
    const { main } = await import('./pr-no-stall.mjs');
    const cli = 'g' + 'h';
    const workflowCalls = [];
    const run = (cmd, args) => {
      if (cmd === cli) workflowCalls.push(args);
      return { status: 0, stdout: '', stderr: '' };
    };
    const GREEN_ROLLUP = [
      {
        __typename: 'CheckRun',
        name: 'PR Ready',
        status: 'COMPLETED',
        conclusion: 'SUCCESS',
      },
    ];
    const nowMs = Date.parse('2026-11-12T08:00:00Z');
    main(['--apply', '--json', '--limit', '2', '--idle-hours', '6'], {
      run,
      nowMs,
      listPrs: () => [
        {
          number: 9,
          isDraft: false,
          mergeable: 'MERGEABLE',
          mergeStateStatus: 'CLEAN',
          headRefName: 'cursor/unenrolled',
          updatedAt: '2026-11-11T20:00:00Z',
          labels: [],
          statusCheckRollup: GREEN_ROLLUP,
        },
      ],
    });
    assert.ok(
      workflowCalls.some(
        args =>
          args.includes('merge-queue-green-enroll.yml') &&
          args.includes('pr_number=9')
      )
    );
  });
});

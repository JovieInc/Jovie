import assert from 'node:assert/strict';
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
import test from 'node:test';

// Replays #29761 (JOV-18244): Company guards run 52038335310 held the head at
// 02:06:28, then CI run 52038335595 of the same group rearmed it at 02:06:51.
const REPO = 'JovieInc/Jovie';
const HEAD = '3938b48ce6f30b9ec2fd1437070114dfc343ee23';
const BASE = '2ebd2a91fcd872073cdb76f4c713eae7adb9a420';
const GROUP = 'e7a2a1b37838fb63006b3df139d85b08940ab6de';
const GUARDS_RUN = 52038335310;
const CI_RUN = 52038335595;
const SCRIPT = resolve('scripts/merge-group-victim-rearm.mjs');

const hold = (overrides = {}) => ({
  context: 'jovie-queue-failure-hold/v1',
  state: 'success',
  created_at: '2026-12-27T02:06:28Z',
  creator: { login: 'jovie-ci-lane[bot]', type: 'Bot' },
  description: `class=deterministic-source;n=1;run=${GUARDS_RUN};try=1`,
  target_url: `https://github.com/${REPO}/actions/runs/${GUARDS_RUN}`,
  ...overrides,
});
const other = {
  created_at: '2026-12-27T02:06:40Z',
  description: 'class=transient-infrastructure;n=2;run=7;try=1',
  target_url: `https://github.com/${REPO}/actions/runs/7`,
};
const filler = { context: 'other', state: 'success' };

// `reads[n]` answers the nth status page read: rows, or null for an API error.
const FAKE_GH = `#!/usr/bin/env node
const { appendFileSync, readFileSync } = require('node:fs');
const args = process.argv.slice(2);
const log = process.env.REARM_TEST_CALLS;
const { reads, head } = JSON.parse(process.env.REARM_TEST_CASE);
const seen = readFileSync(log, 'utf8').split('\\n').filter(Boolean).map(JSON.parse);
appendFileSync(log, JSON.stringify(args) + '\\n');
const send = value => process.stdout.write(JSON.stringify(value));
const isStatusRead = list => list.some(arg => /\\/commits\\/.*\\/statuses\\?/.test(arg));
const text = args.join(' ');
if (text.includes('mutation(')) send({ data: { enqueuePullRequest: { mergeQueueEntry: { position: 14 } } } });
else if (args[1] === 'graphql') send({ data: { repository: { pullRequest: {
  id: 'PR_29761', number: 29761, state: 'OPEN', isDraft: false, body: 'Work', baseRefName: 'main',
  headRefOid: head, mergeStateStatus: 'CLEAN', isInMergeQueue: false, isCrossRepository: false,
  autoMergeRequest: null, labels: { pageInfo: { hasNextPage: false }, nodes: [] } } } } });
else if (isStatusRead(args)) {
  const rows = reads[Math.min(seen.filter(isStatusRead).length, reads.length - 1)];
  if (rows === null) process.exit(1);
  send(rows);
}
else if (/\\/runs\\/${CI_RUN}\\/jobs/.test(text)) send({ jobs: [{ name: 'PR Ready', conclusion: 'failure', check_run_url: 'https://example.test/check-runs/9' }] });
else if (/\\/check-runs\\/9\\/annotations/.test(text)) send([{ path: 'scripts/shared.mjs', message: 'failed' }]);
else if (/\\/pulls\\/29761\\/files/.test(text)) send([{ filename: '.github/workflows/source-validation.yml' }]);
else send([]);
`;

function rearm(reads, head = HEAD) {
  const dir = mkdtempSync(join(tmpdir(), 'rearm-guard-hold-'));
  try {
    const event = join(dir, 'event.json');
    const calls = join(dir, 'calls.jsonl');
    writeFileSync(join(dir, 'gh'), FAKE_GH);
    chmodSync(join(dir, 'gh'), 0o755);
    writeFileSync(calls, '');
    writeFileSync(
      event,
      JSON.stringify({
        workflow_run: {
          id: CI_RUN,
          event: 'merge_group',
          conclusion: 'failure',
          head_branch: `gh-readonly-queue/main/pr-29761-${BASE}`,
          head_sha: GROUP,
          head_repository: { full_name: REPO },
        },
      })
    );
    const result = spawnSync(
      process.execPath,
      [SCRIPT, '--event-path', event],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${dir}:${process.env.PATH}`,
          GITHUB_REPOSITORY: REPO,
          FAILURE_HOLD_RECEIPT: '',
          FAILURE_DEFERRAL_RECEIPT: '',
          REARM_TEST_CALLS: calls,
          REARM_TEST_CASE: JSON.stringify({ reads, head }),
        },
      }
    );
    assert.equal(result.status, 0, result.stderr);
    const log = readFileSync(calls, 'utf8');
    return {
      out: result.stdout,
      enqueued: log.includes('mutation('),
      receipt: log.includes('context=jovie-queue-victim-rearm/v1'),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const skipped = (reads, reason) => {
  const { out, enqueued, receipt } = rearm(reads);
  assert.match(out, new RegExp(`skip #29761:? ${reason}`));
  assert.deepEqual({ enqueued, receipt }, { enqueued: false, receipt: false });
};
const rearmed = (reads, head) => {
  const { out, enqueued, receipt } = rearm(reads, head);
  assert.match(out, /rearm #29761 class=base-branch .*n=1 /);
  assert.deepEqual({ enqueued, receipt }, { enqueued: true, receipt: true });
};

test('#29761: a head the guards run held is not rearmed by the CI run', () => {
  skipped([[hold()]], 'deterministic-source-hold');
});

test('a hold written between the plan and the enqueue stops the rearm', () => {
  skipped([[], [hold()]], 'deterministic-source-hold');
});

test('a victim with no hold is still rearmed, on this head or a new one', () => {
  rearmed([[]]);
  rearmed([[]], 'b0619631785074c79ca18c7bb4ffcc8a94dd6a68');
});

test('a source hold blocks the rearm even under a newer hold of another class', () => {
  skipped([[hold(other), hold()]], 'deterministic-source-hold');
  skipped([[hold(), hold(other)]], 'deterministic-source-hold');
});

test('other hold classes keep their rearm', () => {
  for (const kind of [
    'retryable-product',
    'transient-infrastructure',
    'unclassified',
  ])
    rearmed([
      [hold({ description: `class=${kind};n=1;run=${GUARDS_RUN};try=1` })],
    ]);
});

test('a hold from an untrusted writer or another run is ignored', () => {
  rearmed([
    [
      hold({ creator: { login: 'jovie-ci-lane[bot]', type: 'User' } }),
      hold({ creator: { login: 'other[bot]', type: 'Bot' } }),
      hold({ target_url: `https://github.com/${REPO}/actions/runs/1` }),
      hold({ state: 'failure' }),
    ],
  ]);
});

test('unreadable or truncated statuses skip the rearm in both reads', () => {
  const full = Array(100).fill(filler);
  skipped([null], 'statuses-unreadable');
  skipped([[], null], 'statuses-unreadable');
  skipped([full], 'evidence-truncated');
  skipped([[], full], 'evidence-truncated');
});

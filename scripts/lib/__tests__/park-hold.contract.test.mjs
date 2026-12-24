import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import {
  applyVictimRearms,
  planVictimRearms,
} from '../../merge-group-victim-rearm.mjs';
import { main } from '../../pr-open.mjs';
import { holdParked } from '../pr-publication.mjs';
import { rearmHoldFields } from '../rearm-holds.mjs';
import {
  fakeDiffRunner,
  localRepo,
  okText,
} from './helpers/pr-open-fixture.mjs';

const { load } = createRequire(import.meta.url)('js-yaml');
const PARK = '<!-- jovie-auto-ready: park -->';
const head = 'a'.repeat(40);
const ok = value => okText(JSON.stringify(value));

const plan = body =>
  planVictimRearms({
    runId: 501,
    implicatedPaths: ['apps/web/story.tsx'],
    candidates: [
      {
        prNumber: 10,
        state: 'OPEN',
        isDraft: false,
        baseRefName: 'main',
        headSha: head,
        mergeStateStatus: 'CLEAN',
        files: ['docs/guide.md'],
        statuses: [],
        ...rearmHoldFields({ body }),
      },
      {
        prNumber: 11,
        state: 'OPEN',
        baseRefName: 'main',
        headSha: 'b'.repeat(40),
        mergeStateStatus: 'CLEAN',
        files: ['apps/web/story.tsx'],
        statuses: [],
      },
    ],
  })[0];

test('a ready victim parked after its group failed is not rearmed; an unparked one is', () => {
  assert.deepEqual(plan(`Work\n\n${PARK}`), {
    action: 'skip',
    prNumber: 10,
    reason: 'park-marker',
  });
  assert.equal(plan('Work').action, 'rearm');
});

test('a park gained between the plan and the enqueue stops the rearm', async () => {
  const enabled = [];
  const receipts = [];
  for (const body of ['Work', PARK]) {
    await applyVictimRearms([plan('Work')], {
      readPullRequest: async () => ({
        headSha: head,
        mergeStateStatus: 'CLEAN',
        ...rearmHoldFields({ body }),
      }),
      enable: async () => enabled.push(body),
      writeStatus: async () => receipts.push(body),
    });
  }
  assert.deepEqual(enabled, ['Work']);
  assert.deepEqual(receipts, ['Work']);
});

test('both rearm reads fetch the body the park check needs', () => {
  const source = readFileSync('scripts/merge-group-victim-rearm.mjs', 'utf8');
  const reads = source.match(/pullRequest\(number:\$number\)\{[^}]*/g);
  assert.equal(reads.length, 2);
  for (const read of reads) assert.match(read, /\bbody\b/);
});

test('each sparse checkout carries every local import of its script', () => {
  const { jobs } = load(
    readFileSync('.github/workflows/merge-queue-green-enroll.yml', 'utf8')
  );
  let checked = 0;
  for (const entry of [
    'scripts/merge-group-victim-rearm.mjs',
    'scripts/merge-queue-backend.mjs',
  ]) {
    for (const step of Object.values(jobs).flatMap(job => job.steps ?? [])) {
      const files = (step.with?.['sparse-checkout'] ?? '').split('\n');
      if (!files.includes(entry)) continue;
      checked += 1;
      const queue = [entry];
      for (const file of queue) {
        assert.ok(files.includes(file), `${entry} needs ${file}`);
        for (const [, name] of readFileSync(file, 'utf8').matchAll(
          /^(?:import|export|\}) .*?from '(\.[^']+)'|^\} from '(\.[^']+)'/gm
        )) {
          const next = path.posix.join(path.posix.dirname(file), name ?? '');
          if (name && !queue.includes(next)) queue.push(next);
        }
      }
    }
  }
  assert.equal(checked, 2);
});

function fakePullRequest(state) {
  const live = { isDraft: false, isInMergeQueue: false, armed: true, ...state };
  const steps = [];
  const github = (_cwd, args) => {
    if (args[1] === 'graphql')
      return ok({
        data: {
          repository: {
            pullRequest: {
              isDraft: live.isDraft,
              isInMergeQueue: live.isInMergeQueue,
              autoMergeRequest: live.armed ? { enabledAt: 'now' } : null,
            },
          },
        },
      });
    steps.push(args.slice(1, 4));
    if (args[1] === 'merge') live.armed = live.stuck === true;
    if (args[1] === 'ready') live.isDraft = true;
    if (live.queuesAfter === args[1]) live.isInMergeQueue = true;
    return okText('');
  };
  return { github, live, steps };
}

test('a park disarms auto-merge, returns the PR to draft and says both', () => {
  const pr = fakePullRequest();
  const out = [];
  assert.equal(
    holdParked(pr.github, { number: '42' }, line => out.push(line)),
    0
  );
  assert.deepEqual(pr.steps, [
    ['merge', '42', '--disable-auto'],
    ['ready', '42', '--undo'],
  ]);
  assert.deepEqual(out, ['parked #42: auto-merge disarmed, returned to draft']);
});

test('parking a held draft again changes nothing', () => {
  const pr = fakePullRequest({ isDraft: true, armed: false });
  const out = [];
  holdParked(pr.github, { number: '42' }, line => out.push(line));
  assert.deepEqual(pr.steps, []);
  assert.match(out[0], /already a draft with auto-merge off/);
});

test('a queued PR is left alone, even when it queues part way through', () => {
  for (const [state, steps] of [
    [{ isInMergeQueue: true }, []],
    [{ queuesAfter: 'merge' }, [['merge', '42', '--disable-auto']]],
  ]) {
    const pr = fakePullRequest(state);
    const out = [];
    holdParked(pr.github, { number: '42' }, line => out.push(line));
    assert.deepEqual(pr.steps, steps);
    assert.equal(pr.live.isDraft, false);
    assert.equal(out.length, 1);
    assert.match(out[0], /already in the merge queue.*does not remove it/);
  }
});

test('an incomplete hold is a failure, never a silent park', () => {
  const stuck = fakePullRequest({ stuck: true });
  assert.throws(
    () => holdParked(stuck.github, { number: '42' }, () => {}),
    /did not stay held after: auto-merge disarmed/
  );
  assert.throws(
    () =>
      holdParked(
        () => ({ status: 1, stdout: '', stderr: 'denied' }),
        { number: '42' },
        () => {}
      ),
    /the hold is incomplete: denied/
  );
});

for (const { name, flags, held, fresh } of [
  { name: '--park', flags: ['--park'], held: true, fresh: true },
  {
    name: '--park and no fresh checks',
    flags: ['--park'],
    held: true,
    fresh: false,
  },
  {
    name: '--park and --on-green',
    flags: ['--park', '--on-green'],
    held: true,
    fresh: true,
  },
  { name: 'no park', flags: [], held: false, fresh: true },
])
  test(`pr:open update with ${name} ${held ? 'holds' : 'does not touch'} the PR`, async () => {
    const { repo, cleanup } = localRepo();
    const pr = fakePullRequest();
    const target = {
      number: 42,
      title: 'chore: target PR',
      body: 'Original target body',
      labels: [],
      headRefName: 'target-branch',
      headRefOid: head,
      baseRefOid: 'b'.repeat(40),
      baseRefName: 'main',
      url: 'https://github.com/JovieInc/Jovie/pull/42',
      changedFiles: 1,
    };
    const edits = [];
    const out = [];
    let reads = 0;
    const github = (cwd, args) => {
      if (args[1] === 'view') return ok(target);
      if (args.some(arg => arg.includes('/files?')))
        return ok([
          [
            {
              filename: 'apps/web/lib/target/own.test.ts',
              status: 'added',
              additions: 1,
              deletions: 0,
              patch: '+x',
            },
          ],
        ]);
      if (args.includes('PATCH')) {
        const input = args[args.indexOf('--input') + 1];
        edits.push(JSON.parse(readFileSync(input, 'utf8')).body);
        return okText('');
      }
      if (args[0] === 'pr' || args[1] === 'graphql')
        return pr.github(cwd, args);
      if (args[1].includes('status=failure')) return ok({ workflow_runs: [] });
      const id = reads++ && fresh ? 3 : 1;
      return ok({
        workflow_runs: ['PR Fleet Rules', 'Source Validation'].map(
          (workflow, i) => ({
            id: id + i,
            name: workflow,
            event: 'pull_request',
            head_sha: head,
            head_branch: 'target-branch',
            html_url: `https://github.com/JovieInc/Jovie/actions/runs/${id + i}`,
            pull_requests: [{ number: 42 }],
          })
        ),
      });
    };
    try {
      const code = await main(
        ['update', '42', '--repo', repo, ...flags],
        line => out.push(line),
        {
          github,
          execute: fakeDiffRunner,
          diagnose: () => {},
          pause: async () => {},
        }
      );
      assert.equal(code, fresh ? 0 : 1, out.join('\n'));
      assert.equal(edits.at(-1).includes(PARK), held);
      assert.equal(pr.live.isDraft, held);
      assert.equal(pr.live.armed, !held);
    } finally {
      cleanup();
    }
  });

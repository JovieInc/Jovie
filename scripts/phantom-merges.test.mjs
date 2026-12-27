import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { load } from 'js-yaml';
import { audit } from './phantom-merges.mjs';
import { restoreDraft } from './restore-stack-draft.mjs';

test('the trusted guard rechecks the live base and restores only open, ready stack children', async () => {
  const workflow = load(
    readFileSync('.github/workflows/draft-stack-policy.yml', 'utf8')
  );
  assert.ok(workflow && typeof workflow === 'object');
  assert.ok(
    Reflect.get(workflow, 'on').pull_request_target.types.includes(
      'ready_for_review'
    )
  );
  const job = Reflect.get(workflow, 'jobs')['restore-draft'];
  assert.equal(job.steps[0].with.ref, 'refs/heads/main');
  assert.equal(job.steps.at(-1).run, 'node scripts/restore-stack-draft.mjs');
  const changed = [];
  for (const [ref, draft, state, stackBase = ''] of [
    ['main', false, 'open'],
    ['integration/loop/ui', false, 'open'],
    ['stack', true, 'open'],
    ['closed', false, 'closed'],
    ['feat/oql-2-intent-eval', false, 'open'],
    ['linked-layer', false, 'open', 'main'],
    ['linked-elsewhere', false, 'open', 'feat/other'],
  ]) {
    await restoreDraft('24138', async args => {
      if (args[1] === 'view')
        return JSON.stringify({
          baseRefName: ref,
          isDraft: draft,
          state: String(state).toUpperCase(),
        });
      if (args[0] === 'api') {
        assert.equal(args[1], 'repos/{owner}/{repo}/pulls/24138');
        return `${stackBase}\n`;
      }
      assert.deepEqual(args, ['pr', 'ready', '24138', '--undo']);
      changed.push(ref);
      return '';
    });
  }
  // A layer green enroll readied for its stack's landing stays ready.
  assert.deepEqual(changed, ['feat/oql-2-intent-eval', 'linked-elsewhere']);
});

test('an abandoned merge needs repair until its result ships, even by squash', () => {
  const base = 'a'.repeat(40);
  const child = 'b'.repeat(40);
  const change = `:100644 100644 ${base} ${child} M\0file\0`;
  let history = `@1700000000\0\n${change}`;
  const git = command =>
    ({ 'rev-list': base, log: history, 'diff-tree': change })[command];
  const pulls = [base, child].map((oid, number) => ({
    number,
    mergeCommit: { oid },
    mergedAt: '2026-01-01T00:00:00Z',
  }));
  const report = () => audit(pulls, 'main', git);
  assert.equal(report()[0].status, 'ancestor');
  assert.deepEqual(report()[1].missing, ['file']);
  history = `@1790000000\0\n${change}${history}`;
  assert.equal(report()[1].status, 'equivalent');
  assert.throws(() => audit([{ number: 1 }], 'main', git), /Incomplete/);
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { observeTrain, selectTrain } from './release-train-selector.mjs';

const sha = n => n.toString(16).padStart(40, '0');
const eligible = n => ({ sha: sha(n), sourceRunId: n, sourceAttempt: 1 });
const pending = n => ({ sha: sha(n), id: n, attempt: 1, status: 'queued' });
const repository = 'JovieInc/Jovie';

for (const size of [50, 200]) {
  test(`burst of ${size}: coalesce by verified lineage, not arrival order`, () => {
    const ns = Array.from({ length: size }, (_, i) => i + 1);
    const firstParent = ns.map(sha).reverse();
    const result = selectTrain({
      firstParent,
      fifoSha: sha(2),
      candidates: [eligible(4), eligible(size - 1), eligible(2), eligible(1)],
      pending: ns.filter(n => n !== 2).map(pending),
    });
    assert.equal(result.selected.sha, sha(size - 1));
    assert.deepEqual(
      result.wouldSupersede,
      ns.filter(n => n !== 2 && n < size - 1)
    );
  });
}

test('a rollback holds the writer; only an unstarted first attempt can yield', () => {
  const result = selectTrain({
    firstParent: [4, 3, 2, 1].map(sha),
    fifoSha: sha(2),
    candidates: [eligible(3)],
    pending: [
      { ...pending(1), status: 'in_progress', job: 'rollback-production' },
      { ...pending(2), attempt: 2 },
      { ...pending(2), status: 'waiting' },
      { ...pending(1), id: 5, status: 'pending' },
    ],
  });
  assert.deepEqual(result.wouldSupersede, [5]);
});

test('lost wake: observe durable upstream evidence even with no pending intent', () => {
  const rows = [5, 9, 4, 3].map(n => ({
    sha: sha(n),
    parents: [{ sha: sha(n - 1) }, { sha: sha(9) }],
  }));
  const observation = {
    lane: 'production',
    fifoSha: sha(3),
    runId: '40',
    repository,
    api: route =>
      route.includes('/commits?')
        ? rows
        : { total_count: 0, workflow_runs: [] },
    discover: ({ firstParent }) => {
      assert.deepEqual(firstParent, [5, 4, 3].map(sha));
      return [eligible(9), eligible(4)];
    },
  };
  assert.equal(observeTrain(observation).selected.sha, sha(4));
  assert.throws(
    () => observeTrain({ ...observation, fifoSha: sha(9) }),
    /outside observed main/
  );
});

test('no proved green successor cannot rewind or supersede anything', () => {
  const result = selectTrain({
    firstParent: [5, 4, 3].map(sha),
    fifoSha: sha(4),
    candidates: [eligible(3), eligible(9)],
    pending: [pending(3)],
  });
  assert.equal(result.selected, null);
  assert.deepEqual(result.wouldSupersede, []);
});

for (const lane of ['staging', 'production']) {
  test(`${lane} shadow has no output, gate, or cancellation authority`, () => {
    const workflow = readFileSync(
      new URL(`../workflows/${lane}-controller.yml`, import.meta.url),
      'utf8'
    );
    const observer = workflow
      .split(`- name: Observe latest-green train versus ${lane} FIFO`)[1]
      .split(/\n {0,6}\S/)[0];
    assert.match(observer, /observation unavailable; FIFO unchanged/);
    assert.ok(
      observer.includes(
        lane === 'staging'
          ? '${{ github.token }}'
          : '${{ steps.read-token.outputs.token }}'
      )
    );
    assert.doesNotMatch(observer, /\bid:|\boutputs:/);
    assert.match(
      workflow,
      new RegExp(
        `group: ${lane}-mutation[,\\s]+queue: max[,\\s]+cancel-in-progress: false`
      )
    );
  });
}

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { isDue, main } from './cadence.mjs';

const HOUR = 60 * 60 * 1000;
const WORKFLOW = readFileSync(
  new URL(
    '../../.github/workflows/node-runtime-freshness.yml',
    import.meta.url
  ),
  'utf8'
);
const [BEFORE, REST] = WORKFLOW.split('\n  skill-packs:\n');
const [JOB, AFTER] = REST.split('\n  skill-evals:\n');
const STEPS = JOB.split('\n      - ').slice(1);
const step = text => STEPS.findIndex(entry => entry.includes(text));
const receipt = (checkedAt, extra) => ({
  schema: 'jovie-skill-pack-freshness/v1',
  checkedAt: new Date(checkedAt).toISOString(),
  changed: true,
  packs: [{ name: 'gstack', status: 'bumped' }],
  ...extra,
});

test('a daily clock that starts hours late moves the packs every seventh day', () => {
  // GitHub started this 16:17Z cron between 19:49Z and 22:59Z in December.
  const start = Date.parse('2026-12-23T16:17:00Z');
  const delays = [0, 6.7, 3.5, 1, 5];
  const ran = [];
  let last = null;
  for (let day = 0; day < 70; day++) {
    const now = start + (day * 24 + delays[day % delays.length]) * HOUR;
    if (!isDue(last, new Date(now))) continue;
    ran.push(day);
    last = receipt(now);
  }
  assert.deepEqual(ran, [0, 7, 14, 21, 28, 35, 42, 49, 56, 63]);
});

test('only a finished check holds the next one back', () => {
  const now = new Date('2026-12-24T16:17:00Z');
  const yesterday = '2026-12-23T16:17:00Z';
  const failed = { name: 'gstack', status: 'error' };
  assert.equal(isDue(null, now), true);
  assert.equal(isDue({ checkedAt: yesterday }, now), true);
  assert.equal(isDue(receipt('2026-12-25T16:17:00Z'), now), true);
  assert.equal(
    isDue(receipt(yesterday, { changed: false, packs: [failed] }), now),
    true
  );
  // A PR is open from this run, so the unreadable pack waits its turn.
  assert.equal(
    isDue(
      receipt(yesterday, {
        packs: [failed, { name: 'eve', status: 'bumped' }],
      }),
      now
    ),
    false
  );
  assert.equal(
    isDue(
      receipt(yesterday, {
        changed: false,
        packs: [{ name: 'lavish', status: 'conflict' }],
      }),
      now
    ),
    false
  );
});

test('the step reports due for a forced run or a lost receipt', t => {
  const root = mkdtempSync(join(tmpdir(), 'skill-pack-cadence-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const prior = join(root, 'prior.json');
  const output = join(root, 'output');
  const now = new Date('2026-12-24T16:17:00Z');
  const due = (path, FORCE) => {
    writeFileSync(output, '');
    main([path], { env: { FORCE, GITHUB_OUTPUT: output }, now });
    return readFileSync(output, 'utf8');
  };
  writeFileSync(prior, JSON.stringify(receipt('2026-12-23T16:17:00Z')));
  assert.equal(due(prior, 'false'), 'due=false\n');
  assert.equal(due(prior, 'true'), 'due=true\n');
  assert.equal(due(join(root, 'missing.json'), 'false'), 'due=true\n');
});

test('the weekly gate covers every skill-pack write and nothing else', () => {
  const gate = step('id: due');
  assert.ok(gate > 0 && step('id: packs') > gate);
  assert.match(
    STEPS[step('id: packs')],
    /if: steps\.due\.outputs\.due == 'true'/
  );
  const writers = STEPS.filter(entry => entry.includes('steps.app-token.'));
  assert.ok(writers.length >= 2);
  for (const writer of writers)
    assert.match(writer, /if: steps\.packs\.outputs\.changed == 'true'/);
  assert.doesNotMatch(BEFORE + AFTER, /cadence\.mjs|steps\.due\./);
  assert.equal(WORKFLOW.match(/- cron:/g).length, 1);
});

test('a skipped day proves no repair and an unpublished PR does not count', () => {
  assert.match(
    JOB,
    /remediation_qualified: \$\{\{ steps\.packs\.outcome == 'success' && steps\.packs\.outputs\.attention != 'true' \}\}/
  );
  const upload = step('upload-artifact');
  assert.ok(upload > step('id: bump'));
  assert.match(
    STEPS[upload],
    /steps\.bump\.outcome == 'success'\) && 'skill-pack-freshness' \|\| 'skill-pack-freshness-incomplete'/
  );
});

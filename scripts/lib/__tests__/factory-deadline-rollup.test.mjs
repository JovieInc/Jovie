import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'vitest';
import { healAndEmit } from '../factory-failure-event.mjs';
import {
  HISTORY_PATH,
  INITIATIVES_PATH,
} from '../factory-ratchet-forecast.mjs';
import { REGISTRY_PATH } from '../factory-ratchet-paths.mjs';

test('deadline crossings share one current incident without swallowing the merge-queue alert', async t => {
  const repoRoot = mkdtempSync(join(tmpdir(), 'factory-deadline-rollup-'));
  t.onTestFinished(() => rmSync(repoRoot, { recursive: true, force: true }));
  const now = Date.parse('2027-01-02T06:12:00Z');
  const rows = Array.from({ length: 34 }, (_, index) => ({
    id: `JOV-${10000 + index}`,
    kind: 'issue',
    dueDate: '2026-12-30',
    status: 'Backlog',
  }));
  function write(path, value) {
    const file = join(repoRoot, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(value));
  }
  write(REGISTRY_PATH, {
    entries: [
      {
        id: 'mq-failure-rate',
        kind: 'named-metric',
        direction: 'lower',
        target: 0.1,
      },
    ],
  });
  write(HISTORY_PATH, { samples: { 'mq-failure-rate': { prior: 0.001 } } });
  write('docs/metrics/shipping-slo-latest.json', { queueEjectionRate: 0.02 });
  write(INITIATIVES_PATH, { entries: rows });
  const writes = [];
  const dispatches = [];
  const run = () =>
    healAndEmit({
      repoRoot,
      now,
      stale: [],
      env: {},
      emit: async (event, { action = 'red' } = {}) => {
        writes.push({ ...event, action });
        return { ok: true, action, event };
      },
      dispatch: async workflow => {
        dispatches.push(workflow);
        return { ok: true, reason: 'dispatched' };
      },
    });

  const first = await run();
  const isDeadline = event =>
    event.source.startsWith('factory-red-flag:JOV-') ||
    event.fingerprint === 'factory-red-flag-linear-deadlines';
  assert.equal(
    first.redFlags.filter(flag => flag.id.startsWith('JOV-')).length,
    34
  );
  assert.equal(writes.filter(isDeadline).length, 1);
  assert.deepEqual(dispatches, ['shipping-slo.yml']);
  assert.ok(
    writes.some(
      event =>
        event.fingerprint === 'factory-red-flag-sms-mq-failure-rate' &&
        event.severity === 'P0'
    )
  );
  const rollup = writes.find(isDeadline);
  assert.ok(rollup);
  for (const row of rows) assert.match(rollup.detail, new RegExp(row.id));

  writes.length = 0;
  await run();
  assert.deepEqual(writes.filter(isDeadline), [rollup]);

  writes.length = 0;
  write(INITIATIVES_PATH, {
    entries: [{ ...rows[0], status: 'Done' }, ...rows.slice(1)],
  });
  await run();
  assert.equal(writes.filter(isDeadline).length, 1);
  assert.equal(writes.find(isDeadline)?.fingerprint, rollup.fingerprint);
  assert.doesNotMatch(writes.find(isDeadline)?.detail ?? '', /JOV-10000/);
  for (const row of rows.slice(1))
    assert.match(writes.find(isDeadline)?.detail ?? '', new RegExp(row.id));

  writes.length = 0;
  write(INITIATIVES_PATH, { entries: [] });
  await run();
  assert.equal(writes.filter(isDeadline).length, 1);
  assert.equal(writes.find(isDeadline)?.action, 'green');
});

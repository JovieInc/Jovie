import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { projectActions } from './report.mjs';

const observation = {
  source: 'test fixture',
  start: '2026-12-07T00:00:00Z',
  end: '2026-12-08T00:00:00Z',
  jobs: [1, 2].map(id => ({
    id,
    started_at: '2026-12-07T10:00:00Z',
    completed_at: '2026-12-07T10:00:15Z',
  })),
};

test('rounds each attempt before aggregation and projects scaled usage', () => {
  const report = projectActions({
    observation,
    scale: 2,
    price: { source: 'test rate card', usdPerMinute: 0.1 },
    allowance: {
      source: 'test balance',
      remainingMinutes: 6,
      resetsAt: '2026-12-10T00:00:00Z',
    },
  });
  assert.equal(report.observation.actualMinutes, 0.5);
  assert.equal(report.observation.roundedMinutes, 2);
  assert.equal(report.observation.roundingMinutes, 1.5);
  assert.equal(report.projection.roundedMinutesPerDay, 4);
  assert.equal(report.projection.listCostUsdPerDay, 0.4);
  assert.equal(report.projection.allowance?.runwayDays, 1.5);
  assert.equal(
    report.projection.allowance?.exhaustsAt,
    '2026-12-09T12:00:00.000Z'
  );
  assert.equal(report.decision, 'advisory');
});

test('keeps missing evidence unknown and projects only within the current allowance period', () => {
  const report = projectActions({ observation });
  assert.equal(report.projection.listCostUsdPerDay, null);
  assert.equal(report.projection.allowance, null);
  const allowance = {
    source: 'test balance',
    remainingMinutes: 2,
    resetsAt: '2026-12-09T00:00:00Z',
  };
  assert.equal(
    projectActions({ observation, allowance }).projection.allowance?.exhaustsAt,
    null
  );
  assert.equal(
    projectActions({
      observation,
      allowance: { ...allowance, remainingMinutes: 0 },
    }).projection.allowance?.exhaustsAt,
    '2026-12-08T00:00:00.000Z'
  );
});

test('rejects duplicate attempts, zero-length jobs and jobs outside the observation window', () => {
  const [job] = observation.jobs;
  for (const jobs of [
    [job, job],
    [{ ...job, completed_at: job.started_at }],
    [{ ...job, completed_at: observation.start }],
  ]) {
    assert.throws(
      () => projectActions({ observation: { ...observation, jobs } }),
      /Invalid or duplicate completed job/
    );
  }
});

test('CLI reads a snapshot from stdin and fails invalid input', () => {
  const entrypoint = fileURLToPath(new URL('./report.mjs', import.meta.url));
  /** @param {string} input */
  const run = input =>
    spawnSync(process.execPath, [entrypoint], { input, encoding: 'utf8' });
  const valid = run(JSON.stringify({ observation }));
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(JSON.parse(valid.stdout).observation.roundedMinutes, 2);
  assert.equal(run('{}').status, 1);
});

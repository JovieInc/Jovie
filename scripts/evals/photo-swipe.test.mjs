import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { evaluatePhotoSwipes } from './photo-swipe.mjs';

function event(id, verdict, rank, minute, options = {}) {
  return {
    clientAssetKey: id.toString(16).padStart(64, '0'),
    decidedAt: `2026-12-01T18:${String(minute).padStart(2, '0')}:00Z`,
    verdict,
    viewedOriginal: false,
    cull: { rank, faceCount: 0, aestheticsOverall: 0.3 },
    edit: {
      engine: 'coreimage-auto/v1',
      filters: [{ name: 'CIExposureAdjust', params: { inputEV: 0.2 } }],
    },
    ...options,
  };
}

const originalPass = event(2, 'pass', 2, 2, {
  viewedOriginal: true,
  cull: { rank: 2, faceCount: 1, aestheticsOverall: -0.1 },
});

const fixture = {
  fromDay: '2026-12-01',
  throughDay: '2026-12-03',
  batches: [
    {
      day: '2026-12-01',
      verdicts: [
        event(1, 'keep', 1, 1),
        originalPass,
        originalPass,
        event(3, 'keep', 3, 3),
        event(3, 'undo', 3, 4),
        event(4, 'keep', 16, 5),
        event(5, 'pass', 4, 6, { viewedOriginal: true }),
        event(5, 'keep', 4, 7),
      ],
    },
    { day: '2026-12-03', verdicts: [] },
  ],
};

test('measures final decisions and distinguishes empty decks from missing batch days', () => {
  const report = evaluatePhotoSwipes(fixture);
  assert.deepEqual(report.top15, {
    decided: 3,
    kept: 2,
    keepRate: 2 / 3,
    editRegrets: 1,
    editRegretRate: 1 / 3,
  });
  assert.deepEqual(report.daily['2026-12-01'], report.top15);
  assert.equal(report.daily['2026-12-03'].keepRate, null);
  assert.deepEqual(report.daysWithNoBatch, ['2026-12-02']);
  assert.equal(report.decidedPhotos, 4);
  assert.equal(report.byRank[2].keepRate, 0);
  assert.equal(report.byRank[3], undefined);
  assert.equal(report.byAesthetics['below-0'].editRegretRate, 1);
  assert.equal(report.byFaceCount[0].keepRate, 1);
  assert.deepEqual(report.byFilterSet.CIExposureAdjust, report.top15);
  assert.deepEqual(report.byEditEngine['coreimage-auto/v1'], report.top15);
});

test('deduplicates pass cases and preserves a pass after a later changed decision', () => {
  const report = evaluatePhotoSwipes(fixture);
  assert.deepEqual(report.cases[0], {
    clientAssetKey: originalPass.clientAssetKey,
    decidedAt: '2026-12-01T18:02:00.000Z',
    verdict: 'pass',
    edit: originalPass.edit,
  });
  assert.equal(report.cases.length, 2);
  const reversed = fixture.batches
    .slice()
    .reverse()
    .map(batch => ({
      ...batch,
      verdicts: batch.verdicts.slice().reverse(),
    }));
  assert.deepEqual(
    evaluatePhotoSwipes({ ...fixture, batches: reversed }),
    report
  );
});

test('re-evaluation is due at 200 decisions or 14 days from the first batch', () => {
  assert.equal(
    evaluatePhotoSwipes({ ...fixture, throughDay: '2026-12-14' })
      .reevaluationDue,
    false
  );
  assert.equal(
    evaluatePhotoSwipes({ ...fixture, throughDay: '2026-12-15' })
      .reevaluationDue,
    true
  );
  const verdicts = Array.from({ length: 200 }, (_, i) =>
    event(i, 'keep', 1 + (i % 15), i % 60)
  );
  const evaluate = rows =>
    evaluatePhotoSwipes({
      ...fixture,
      batches: [{ day: '2026-12-01', verdicts: rows }],
    });
  assert.equal(evaluate(verdicts.slice(1)).reevaluationDue, false);
  assert.equal(evaluate(verdicts).reevaluationDue, true);
});

test('rejects conflicting replays and URL-valued case params', () => {
  function evaluate(verdicts) {
    return evaluatePhotoSwipes({
      ...fixture,
      batches: [{ day: '2026-12-01', verdicts }],
    });
  }
  assert.throws(
    () => evaluate([originalPass, { ...originalPass, verdict: 'keep' }]),
    /replay key/
  );
  const edit = {
    engine: 'coreimage-auto/v1',
    filters: [
      {
        name: 'CIExposureAdjust',
        params: { inputEV: 'https://example.com/photo.jpg' },
      },
    ],
  };
  assert.throws(
    () => evaluate([{ ...originalPass, edit }]),
    /filter parameter/
  );
});

test('the JSON read contains aggregate metrics while the case export carries private keys', () => {
  const script = fileURLToPath(new URL('./photo-swipe.mjs', import.meta.url));
  const run = (...args) =>
    spawnSync(process.execPath, [script, ...args], {
      input: JSON.stringify(fixture),
      encoding: 'utf8',
    });
  const metrics = run();
  assert.equal(metrics.status, 0, metrics.stderr);
  assert.equal(metrics.stdout.includes(originalPass.clientAssetKey), false);
  assert.equal(JSON.parse(metrics.stdout).caseCount, 2);
  const cases = run('--cases');
  assert.equal(cases.status, 0, cases.stderr);
  assert.deepEqual(
    JSON.parse(cases.stdout),
    evaluatePhotoSwipes(fixture).cases
  );
});

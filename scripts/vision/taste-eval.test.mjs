import assert from 'node:assert/strict';
import test from 'node:test';
import { readTasteLabels } from '../invariants/art-direction/taste-labels.mjs';
import {
  agreement,
  correctionsPerAsset,
  exitCheck,
  runEval,
  status,
} from './taste-eval.mjs';

test('the Dec 4 baseline counts fix and kill calls per distinct asset', () => {
  const rows = [
    { id: 'a', date: '2026-12-04', asset: 'hero', verdict: 'fix' },
    { id: 'b', date: '2026-12-04', asset: 'hero', verdict: 'reject' },
    { id: 'c', date: '2026-12-04', asset: 'logo', verdict: 'approve' },
    { id: 'd', date: '2026-12-04', asset: 'logo', verdict: 'fix', by: 'agent' },
    { id: 'e', date: '2026-12-05', asset: 'logo', verdict: 'fix' },
  ];
  assert.deepEqual(correctionsPerAsset(rows, { from: '2026-12-04' }), {
    from: '2026-12-04',
    to: '2026-12-04',
    calls: 3,
    corrections: 2,
    assets: 2,
    perAsset: 1,
  });
  assert.equal(status(rows).baseline.perAsset, 1);
});

test('agreement counts failures as misses and lists rows still missing images', () => {
  const rows = [
    { id: 'a', verdict: 'approve', image: 'x' },
    { id: 'b', verdict: 'reject', image: 'y' },
    { id: 'c', verdict: 'fix', image: 'z' },
    { id: 'd', verdict: 'fix' },
  ];
  const results = new Map([
    ['a', { ok: true, verdict: 'keep' }],
    ['b', { ok: true, verdict: 'keep' }],
    ['c', { ok: false, error: 'bad json' }],
  ]);
  const out = agreement(rows, results);
  assert.equal(out.judged, 3);
  assert.equal(out.matches, 1);
  assert.deepEqual(out.needsImage, ['d']);
  assert.equal(out.misses.length, 2);
});

test('the Dec 19 bar needs 85% agreement on a full held-out set and halved corrections', () => {
  const baseline = { perAsset: 1.6 };
  assert.equal(
    exitCheck({
      retrievalRate: 0.9,
      heldoutJudged: 50,
      baseline,
      window: { perAsset: 0.7 },
    }).pass,
    true
  );
  assert.equal(
    exitCheck({
      retrievalRate: 0.84,
      heldoutJudged: 50,
      baseline,
      window: { perAsset: 0.7 },
    }).pass,
    false
  );
  assert.equal(
    exitCheck({
      retrievalRate: 0.9,
      heldoutJudged: 20,
      baseline,
      window: { perAsset: 0.7 },
    }).pass,
    false
  );
  assert.equal(
    exitCheck({
      retrievalRate: 0.9,
      heldoutJudged: 50,
      baseline,
      window: { perAsset: 0.9 },
    }).pass,
    false
  );
  assert.equal(
    exitCheck({
      retrievalRate: 0.9,
      heldoutJudged: 50,
      baseline,
      window: { perAsset: null },
    }).pass,
    false
  );
});

test('a run judges only held-out rows with images, in both modes, one call at a time', async () => {
  let inFlight = 0;
  let peak = 0;
  const transport = async () => {
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    await new Promise(r => setTimeout(r, 1));
    inFlight -= 1;
    return '{"verdict":"kill","leanedOn":["ASR-026"],"reason":"r"}';
  };
  const report = await runEval({ rows: readTasteLabels(), transport });
  assert.equal(peak, 1);
  for (const mode of ['rules', 'retrieval']) {
    const m = report.byMode[mode];
    assert.equal(m.judged + m.needsImage.length, report.heldout);
  }
});

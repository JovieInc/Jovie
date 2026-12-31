import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  classifyFixForwardRepairStrength,
  findFixForwards,
} from './lib/clean-merges.mjs';

const fixtures = JSON.parse(
  readFileSync(
    new URL('./fixtures/clean-merges-fix-forward-pairs.json', import.meta.url),
    'utf8'
  )
);

for (const pair of fixtures.pairs) {
  test(`fix-forward fixture ${pair.id} → ${pair.expectedStrength ?? 'spurious'}`, () => {
    const strength = classifyFixForwardRepairStrength(
      pair.laterBody,
      pair.originPr,
      pair.laterSubject
    );
    assert.equal(strength, pair.expectedStrength);
  });
}

test('findFixForwards keeps strength and drops spurious git-log-only edges', () => {
  const merges = fixtures.pairs.map(pair => ({
    pr: pair.laterPr,
    ts: 100,
    subject: pair.laterSubject,
    body: pair.laterBody,
  }));
  for (const pair of fixtures.pairs) {
    merges.push({
      pr: pair.originPr,
      ts: 0,
      subject: `origin (#${pair.originPr})`,
      body: '',
    });
  }
  const links = findFixForwards(merges);
  for (const pair of fixtures.pairs) {
    const edge = links.find(
      row => row.originPr === pair.originPr && row.fixPr === pair.laterPr
    );
    if (!pair.expectedStrength) {
      assert.equal(edge, undefined, `spurious ${pair.id} must not link`);
      continue;
    }
    assert.ok(edge, `missing link for ${pair.id}`);
    assert.equal(edge.strength, pair.expectedStrength);
  }
});

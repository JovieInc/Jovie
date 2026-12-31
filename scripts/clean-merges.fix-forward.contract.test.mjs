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

for (const pair of fixtures.pairs.filter(row => row.label !== 'unknown')) {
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
  const pairs = fixtures.pairs.filter(row => row.label !== 'unknown');
  const merges = pairs.map(pair => ({
    pr: pair.laterPr,
    ts: 100,
    subject: pair.laterSubject,
    mergeBody: '',
    body: '',
    prBody: pair.laterBody,
    prBodyFetchStatus: 'ok',
  }));
  for (const pair of pairs) {
    merges.push({
      pr: pair.originPr,
      ts: 0,
      subject: `origin (#${pair.originPr})`,
      mergeBody: '',
      body: '',
    });
  }
  const { links } = findFixForwards(merges, { evidenceMode: 'pr-body' });
  for (const pair of pairs) {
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

test('fix-forward with pr body unavailable does not imply clean repair verdict', () => {
  const merges = [
    {
      pr: 90001,
      ts: 0,
      subject: 'feat: origin (#90001)',
      mergeBody: '',
      body: '',
    },
    {
      pr: 90002,
      ts: 36,
      subject: 'fix(ci): repair drift (#90002)',
      mergeBody: 'Follow-up tie to #90001 in squash subject only.',
      body: 'Follow-up tie to #90001 in squash subject only.',
      prBody: '',
      prBodyFetchStatus: 'failed',
    },
  ];
  const { links, evidenceUnavailable } = findFixForwards(merges, {
    evidenceMode: 'pr-body',
  });
  assert.equal(links.length, 0);
  assert.equal(evidenceUnavailable.length, 1);
  assert.equal(evidenceUnavailable[0].originPr, 90001);
});

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  check,
  declaredBudget,
  scanRepo,
  tighten,
} from '../github-app-token-budget.mjs';

test('declaredBudget parses workflow header', () => {
  const text = `# jovie-bot-token-budget: 3 calls/run - dependency review\non: pull_request`;
  assert.deepEqual(declaredBudget(text), {
    calls: 3,
    reason: 'dependency review',
  });
});

test('scanRepo flags workflows that mint Jovie Bot without a declaration', () => {
  const found = {
    'ci.yml': { 'bot-mint-unbudgeted': 1 },
    'source-validation.yml': { 'bot-mint-unbudgeted': 1 },
  };
  const ratchet = { 'ci.yml': { 'bot-mint-unbudgeted': 1 } };
  const errors = check({ found, ratchet });
  assert.match(errors.join('\n'), /source-validation/);
});

test('tighten only shrinks grandfathered counts', () => {
  const next = tighten(
    { 'old.yml': { 'bot-mint-unbudgeted': 1 } },
    { 'old.yml': { 'bot-mint-unbudgeted': 0 } }
  );
  assert.equal(next['old.yml']['bot-mint-unbudgeted'], 0);
});

test('scanRepo finds at least source-validation on this repo', () => {
  const found = scanRepo(process.cwd());
  assert.ok(found['source-validation.yml']);
});

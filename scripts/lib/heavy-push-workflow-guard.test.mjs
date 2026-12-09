import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import {
  checkHeavyPushWorkflows,
  everyJobHasTimeout,
  hasPushPathFilter,
  pushTriggersMain,
} from './heavy-push-workflow-guard.mjs';

const root = join(import.meta.dirname, '../..');

test('nightly-testing-agent uses lanes clock not push', () => {
  const text = readFileSync(
    join(root, '.github/workflows/nightly-testing-agent.yml'),
    'utf8'
  );
  assert.equal(pushTriggersMain(text), false);
  assert.match(text, /clock_nightly_testing_agent/);
});

test('visual-a11y and golden-path satisfy heavy push invariants', () => {
  const errors = checkHeavyPushWorkflows(root).filter(
    e => !e.includes('codeql.yml') && !e.includes('next-build-cache-warm.yml')
  );
  assert.equal(errors.join('\n'), '');
});

test('detects missing push path filters', () => {
  const trigger = 'push:\n  branches: [main]\n';
  assert.equal(hasPushPathFilter(trigger), false);
  const filtered = "push:\n  branches: [main]\n  paths:\n    - 'apps/**'\n";
  assert.equal(hasPushPathFilter(filtered), true);
});

test('pushTriggersMain matches main-only workflows', () => {
  const golden = readFileSync(
    join(root, '.github/workflows/golden-path.yml'),
    'utf8'
  );
  assert.equal(pushTriggersMain(golden), false);
});

test('everyJobHasTimeout requires numeric timeouts on all jobs', () => {
  const sample = `
jobs:
  a:
    runs-on: ubuntu-latest
    timeout-minutes: 3
    steps: []
  b:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps: []
`;
  assert.equal(everyJobHasTimeout(sample, 3), true);
  assert.equal(everyJobHasTimeout(sample, 5), false);
});

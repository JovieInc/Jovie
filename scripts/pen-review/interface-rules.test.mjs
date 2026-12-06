import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { parseInterfaceRules, readInterfaceRules } from './interface-rules.mjs';

const require = createRequire(import.meta.url);
const { messages } = require('../../apps/web/eslint-rules/ui-feel.js').meta;

test('every source is represented and each new rule names a real lint check', () => {
  const rules = readInterfaceRules();
  const sources = new Set(rules.map(({ id }) => id.split('-')[0]));
  assert.deepEqual(
    sources,
    new Set(['feel', 'type', 'baseline', 'vercel', 'jovie'])
  );
  for (const { id, status, owner } of rules) {
    if (status === 'new') {
      const check = owner.match(/\/ `(\w+)`$/)?.[1];
      assert.ok(
        Object.hasOwn(messages, check),
        id + ' needs a valid ui-feel check'
      );
    }
  }
});

test('missing status, missing owner and duplicate IDs fail table parsing', () => {
  const header =
    '| ID | Status | Owner or reason | Rule |\n| --- | --- | --- | --- |\n';
  const valid = '| feel-example | covered | Motion | Use motion tokens |';
  for (const input of [
    valid.replace('covered', ''),
    valid.replace('Motion', ''),
    valid + '\n' + valid,
  ])
    assert.throws(
      () => parseInterfaceRules(header + input),
      /Invalid interface rule/
    );
});

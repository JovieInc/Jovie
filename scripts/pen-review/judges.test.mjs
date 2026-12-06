import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { parseInterfaceRules, readInterfaceRules } from './interface-rules.mjs';
import { parseJudgeReply, personaPrompt, textInventory } from './judges.mjs';

test('judge reply parsing, persona prompts and inventory', () => {
  assert.deepEqual(
    parseJudgeReply(
      'ok ```{"material": true, "issue": "CTA hidden", "element": "button", "fix": "raise it"}```'
    ),
    { material: true, issue: 'CTA hidden', element: 'button', fix: 'raise it' }
  );
  assert.equal(parseJudgeReply('no json'), null);
  assert.throws(() => personaPrompt('nobody', {}, ''), /unknown persona/);
  const p = personaPrompt(
    'heritage-manager',
    { surface: 'S1', mission: 'm', audience: 'a' },
    '- x'
  );
  assert.match(p, /intended state|deliberately shows one state/);
  assert.match(
    textInventory({
      nodes: [
        { t: 'text', tx: 'B', x: 0, y: 2 },
        { t: 'text', tx: 'A', x: 0, y: 1 },
      ],
    }),
    /^- A\n- B/
  );
});

test('settled product decisions reach every judge prompt; none means no line', async () => {
  const { personaPrompt } = await import('./judges.mjs');
  const brief = {
    surface: 'S5',
    mission: 'm',
    audience: 'a',
    decisions: ['Invites are sent by the artist from their own Gmail.'],
  };
  assert.match(
    personaPrompt('premium-critic', brief, '- x'),
    /Settled product decisions.*own Gmail/
  );
  assert.doesNotMatch(
    personaPrompt('premium-critic', { surface: 'S5', mission: 'm' }, '- x'),
    /Settled product decisions/
  );
});

test('premium review applies the interface table and excludes skipped rules', () => {
  const prompt = personaPrompt(
    'premium-critic',
    { surface: 'Library', mission: 'Find work' },
    ''
  );
  assert.match(prompt, /jovie-gradient/);
  assert.doesNotMatch(prompt, /baseline-palette/);
});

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

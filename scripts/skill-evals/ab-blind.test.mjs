import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  armMapping,
  buildBlindContextPrompt,
  decideFromResults,
  digestText,
  evaluateBlindAb,
  loadFixedTasks,
  planAbRuns,
} from './ab-blind.mjs';
import { gateDecision } from './ab-pr-gate.mjs';
import {
  formatAbReceiptMarker,
  parseAbReceipts,
  validateAbReceipt,
} from './ab-receipt.mjs';
import { fileInAbScope, listScopedChanges } from './ab-scope.mjs';

test('fixed task set loads with at least ten tasks', () => {
  const tasks = loadFixedTasks();
  assert.ok(tasks.length >= 10);
  assert.ok(tasks.some(task => task.kind === 'deliberate-red'));
});

test('blind prompts never label A or B for the model', () => {
  const prompt = buildBlindContextPrompt({
    task: 'go',
    contextText: 'Rule body',
    armLabel: 'arm-one',
  });
  assert.match(prompt, /arm-one/);
  assert.doesNotMatch(
    prompt,
    /\btext-A\b|\btext-B\b|current arm|candidate arm/i
  );
});

test('arm mapping is deterministic for the same inputs', () => {
  const first = armMapping({ taskId: 't1', attempt: 1, seed: 9 });
  const again = armMapping({ taskId: 't1', attempt: 1, seed: 9 });
  assert.deepEqual(first, again);
  assert.ok(['A', 'B'].includes(first.armOne));
});

test('decision rejects regression on deliberate-red tasks', () => {
  const tasks = [
    { id: 'n', kind: 'normal', prompt: 'p', expect: [{ includes: 'ok' }] },
    {
      id: 'r',
      kind: 'deliberate-red',
      prompt: 'p',
      expect: [{ includes: 'ok' }],
    },
  ];
  const results = [
    {
      id: 'n',
      attempt: 1,
      mapping: { armOne: 'A', armTwo: 'B' },
      arms: {
        armOne: { pass: true },
        armTwo: { pass: true },
      },
    },
    {
      id: 'r',
      attempt: 1,
      mapping: { armOne: 'A', armTwo: 'B' },
      arms: {
        armOne: { pass: true },
        armTwo: { pass: false },
      },
    },
  ];
  const decision = decideFromResults({ results, tasks });
  assert.equal(decision.verdict, 'reject-regression');
});

test('decision ships candidate when B wins normal tasks', () => {
  const tasks = [
    { id: 'n', kind: 'normal', prompt: 'p', expect: [{ includes: 'ok' }] },
  ];
  const results = [
    {
      id: 'n',
      attempt: 1,
      mapping: { armOne: 'A', armTwo: 'B' },
      arms: { armOne: { pass: false }, armTwo: { pass: true } },
    },
  ];
  const decision = decideFromResults({ results, tasks });
  assert.equal(decision.verdict, 'ship-candidate');
  assert.ok(decision.summary.scoreB > decision.summary.scoreA);
});

test('evaluateBlindAb shuffles arms and grades without arm hints', async () => {
  const tasks = [
    {
      id: 'only',
      kind: 'normal',
      prompt: 'say the word win',
      expect: [{ includes: 'win' }],
    },
  ];
  const seen = [];
  const run = async ({ prompt }) => {
    seen.push(prompt);
    const text = prompt.includes('CONTEXT-B') ? 'win' : 'lose';
    return { text, costUsd: 0 };
  };
  const receipt = await evaluateBlindAb({
    textA: 'CONTEXT-A',
    textB: 'CONTEXT-B',
    tasks,
    model: 'mock',
    run,
    seed: 2,
  });
  assert.equal(receipt.status, 'executed');
  assert.equal(receipt.blind, true);
  assert.ok(seen.every(line => !line.includes('CONTEXT-A vs CONTEXT-B')));
});

test('receipt markers round-trip', () => {
  const receipt = {
    head: 'a'.repeat(40),
    scope: 'AGENTS.md',
    textA: digestText('a'),
    textB: digestText('b'),
    verdict: 'ship-candidate',
    status: 'executed',
    summary: { scoreA: 0.5, scoreB: 0.9, lift: 0.4, noiseBand: 0.25 },
  };
  const body = `intro\n${formatAbReceiptMarker(receipt)}\n`;
  const parsed = parseAbReceipts(body);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].verdict, 'ship-candidate');
  assert.equal(
    validateAbReceipt(parsed[0], { head: receipt.head, scope: receipt.scope })
      .ok,
    true
  );
});

test('scope detects rule and skill paths', () => {
  assert.equal(fileInAbScope('AGENTS.md'), true);
  assert.equal(fileInAbScope('.claude/rules/db.md'), true);
  assert.equal(fileInAbScope('apps/web/foo.ts'), false);
  assert.deepEqual(
    listScopedChanges(['AGENTS.md', 'apps/web/a.ts', '.claude/rules/x.md']),
    ['.claude/rules/x.md', 'AGENTS.md']
  );
});

test('pr gate reports missing receipt without strict mode', () => {
  const decision = gateDecision({
    changed: ['AGENTS.md'],
    head: 'b'.repeat(40),
    base: 'a'.repeat(40),
    body: '',
    strict: false,
  });
  assert.equal(decision.action, 'report');
  assert.deepEqual(decision.missing, ['AGENTS.md']);
});

test('pr gate tolerates scoped files added on the PR branch', () => {
  const path = '.claude/skills/design-principles/SKILL.md';
  const decision = gateDecision({
    changed: [path],
    head: 'b'.repeat(40),
    base: 'a'.repeat(40),
    body: '',
    textByFile: { [path]: { base: '', head: 'new skill body' } },
    strict: false,
  });
  assert.equal(decision.action, 'report');
  assert.deepEqual(decision.missing, [path]);
});

test('planAbRuns enforces the relay cap', () => {
  const tasks = loadFixedTasks();
  assert.throws(
    () => planAbRuns({ tasks, repeats: 2, maxRuns: 4 }),
    /over cap/
  );
});

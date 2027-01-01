import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  armMapping,
  assertAbContextBudget,
  buildBlindContextPrompt,
  decideFromResults,
  digestText,
  evaluateBlindAb,
  fixedTasksDigest,
  loadCiAbTasks,
  loadFixedTasks,
  MAX_AB_CONTEXT_BYTES,
  planAbRuns,
} from './ab-blind.mjs';
import { gateDecision } from './ab-pr-gate.mjs';
import {
  formatAbReceiptMarker,
  parseAbReceipts,
  validateAbReceipt,
  validateTrustedAbReceipt,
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
  assert.equal(fileInAbScope('canon/FLEET.md'), true);
  assert.equal(fileInAbScope('apps/web/foo.ts'), false);
  assert.deepEqual(
    listScopedChanges(['AGENTS.md', 'apps/web/a.ts', '.claude/rules/x.md']),
    ['.claude/rules/x.md', 'AGENTS.md']
  );
});

test('scope excludes machine-readable canon from skill/rule A/B', () => {
  assert.equal(fileInAbScope('canon/automation-registry.jsonl'), false);
  assert.equal(fileInAbScope('canon/invariants.jsonl'), false);
  assert.equal(fileInAbScope('canon/ownership.json'), false);
  assert.equal(fileInAbScope('canon/certification/flows/jovie-web.mjs'), false);
  assert.equal(fileInAbScope('canon/fleet-relay.pub'), false);
  assert.deepEqual(
    listScopedChanges([
      'canon/automation-registry.jsonl',
      'canon/FLEET.md',
      'apps/web/a.ts',
    ]),
    ['canon/FLEET.md']
  );
  const registry = readFileSync('canon/automation-registry.jsonl');
  assert.ok(
    registry.byteLength > MAX_AB_CONTEXT_BYTES,
    'registry still exceeds the judge budget; raising the cap reopens truncation'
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

test('loadCiAbTasks fits the default fixed set within MAX_AB_RUNS', () => {
  const tasks = loadFixedTasks();
  assert.throws(() => planAbRuns({ tasks, repeats: 1 }), /over cap/);
  const ci = loadCiAbTasks(tasks);
  assert.ok(ci.length >= 10);
  assert.ok(
    ci.some(task => task.id === 'tests-mock-external'),
    'CI subset must keep the stripe-delivery outcome task'
  );
  assert.doesNotThrow(() => planAbRuns({ tasks: ci, repeats: 1 }));
});

test('evaluateBlindAb refuses oversized context before calling the relay', async () => {
  let called = 0;
  const run = async () => {
    called += 1;
    return { text: 'ok', costUsd: 0 };
  };
  await assert.rejects(
    evaluateBlindAb({
      textA: 'x'.repeat(MAX_AB_CONTEXT_BYTES + 1),
      textB: 'short',
      tasks: [
        {
          id: 'only',
          kind: 'normal',
          prompt: 'p',
          expect: [{ includes: 'ok' }],
        },
      ],
      model: 'mock',
      run,
      scope: 'canon/FLEET.md',
    }),
    /A\/B context textA \(canon\/FLEET.md\) exceeds/
  );
  assert.equal(called, 0);
  assert.doesNotThrow(() =>
    assertAbContextBudget('x'.repeat(MAX_AB_CONTEXT_BYTES), 'textA')
  );
});

test('truncated judge answers leave an incomplete receipt that fails the gate', async () => {
  const tasks = [
    {
      id: 'tests-mock-external',
      kind: 'normal',
      prompt: 'Add a unit test for the Stripe webhook handler.',
      expect: [{ outcome: 'stripe-delivery' }],
    },
  ];
  const run = async () => {
    throw new Error('judge answer truncated (finish_reason length)');
  };
  const receipt = await evaluateBlindAb({
    textA: 'rule a',
    textB: 'rule b',
    tasks,
    model: 'mock',
    run,
    scope: 'AGENTS.md',
  });
  assert.equal(receipt.status, 'incomplete');
  assert.equal(receipt.verdict, 'error');
  assert.ok(
    receipt.errors.some(row =>
      /tests-mock-external attempt 1 armOne: judge answer truncated/.test(row)
    )
  );
  const head = 'b'.repeat(40);
  const decision = gateDecision({
    changed: ['AGENTS.md'],
    head,
    base: 'a'.repeat(40),
    body: '',
    textByFile: { 'AGENTS.md': { base: 'rule a', head: 'rule b' } },
    strict: true,
    ciReceiptsByScope: new Map([
      [
        'AGENTS.md',
        {
          ...receipt,
          head,
          scope: 'AGENTS.md',
          proof: 'workers-ai-included',
          ci: true,
          producerRunId: '1',
          tasksHash: 'hash',
        },
      ],
    ]),
    tasksHash: 'hash',
    ciRunId: '1',
  });
  assert.equal(decision.action, 'fail');
  assert.match(decision.invalidCi[0].reason, /status incomplete/);
});

test('planAbRuns enforces the relay cap', () => {
  const tasks = loadFixedTasks();
  assert.throws(
    () => planAbRuns({ tasks, repeats: 2, maxRuns: 4 }),
    /over cap/
  );
});

test('trusted receipt rejects mock proof and zero-lift', () => {
  const tasksHash = fixedTasksDigest();
  const head = 'c'.repeat(40);
  const mock = {
    head,
    scope: 'AGENTS.md',
    textA: digestText('a'),
    textB: digestText('b'),
    verdict: 'ship-candidate',
    status: 'executed',
    summary: { scoreA: 0, scoreB: 1, lift: 1 },
    proof: 'hermetic-mock',
    model: 'mock/hermetic',
    tasksHash,
  };
  assert.equal(validateTrustedAbReceipt(mock, { head, tasksHash }).ok, false);
  const zero = {
    ...mock,
    proof: 'workers-ai-included',
    model: 'claude',
    verdict: 'zero-lift',
  };
  assert.equal(validateTrustedAbReceipt(zero, { head, tasksHash }).ok, false);
  const cap = {
    ...mock,
    proof: 'workers-ai-included',
    model: 'claude',
    status: 'capacity-skipped',
    verdict: 'capacity-skipped',
  };
  assert.equal(validateTrustedAbReceipt(cap, { head, tasksHash }).ok, false);
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import {
  abTasksDigest,
  armMapping,
  buildBlindContextPrompt,
  decideFromResults,
  digestAbResults,
  digestText,
  evaluateBlindAb,
  fixedTasksDigest,
  loadCiAbTasks,
  loadFixedTasks,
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

test('loadCiAbTasks fits the default fixed set within MAX_AB_RUNS', () => {
  const tasks = loadFixedTasks();
  assert.throws(() => planAbRuns({ tasks, repeats: 1 }), /over cap/);
  const ci = loadCiAbTasks(tasks);
  assert.ok(ci.length >= 10);
  assert.doesNotThrow(() => planAbRuns({ tasks: ci, repeats: 1 }));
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

test('strict gate fails pasted #30292 mock markers', () => {
  const body = readFileSync(
    resolve('scripts/skill-evals/fixtures/pr-30292-body.txt'),
    'utf8'
  );
  const head = 'a0bb29d0a726daf60f784ff68612613053a863dd';
  const scoped = [
    '.agents/skills/skill-roots/SKILL.md',
    '.claude/skills/skill-roots/SKILL.md',
  ];
  const decision = gateDecision({
    changed: scoped,
    head,
    base: 'b'.repeat(40),
    body,
    textByFile: Object.fromEntries(
      scoped.map(path => [path, { base: '', head: 'skill' }])
    ),
    strict: true,
    ciReceiptsByScope: new Map(),
    tasksHash: fixedTasksDigest(),
  });
  assert.equal(decision.action, 'fail');
  assert.ok(decision.badMarkers?.length >= 2);
});

test('strict gate passes revert-only scoped deletes', () => {
  const path = '.claude/skills/skill-roots/SKILL.md';
  const base = 'a'.repeat(40);
  const head = 'b'.repeat(40);
  const decision = gateDecision({
    changed: [path],
    head,
    base,
    body: '',
    textByFile: { [path]: { base: 'was', head: '' } },
    strict: true,
    ciReceiptsByScope: new Map(),
  });
  assert.equal(decision.action, 'pass');
  assert.equal(decision.mode, 'revert-only');
});

test('strict gate rejects missing CI receipt on prose edits', () => {
  const path = 'AGENTS.md';
  const decision = gateDecision({
    changed: [path],
    head: 'b'.repeat(40),
    base: 'a'.repeat(40),
    body: '',
    textByFile: { [path]: { base: 'old', head: 'new' } },
    strict: true,
    ciReceiptsByScope: new Map(),
  });
  assert.equal(decision.action, 'fail');
  assert.deepEqual(decision.missingCi, [path]);
});

test('strict gate accepts trusted CI ship-candidate receipt', () => {
  const path = 'AGENTS.md';
  const head = 'b'.repeat(40);
  const tasksHash = fixedTasksDigest();
  const textA = 'old';
  const textB = 'new';
  const results = [
    {
      id: 'copy-hero-no-stock',
      attempt: 1,
      arms: { armOne: { pass: true }, armTwo: { pass: true } },
    },
  ];
  const ciReceipt = {
    head,
    scope: path,
    textA: digestText(textA),
    textB: digestText(textB),
    verdict: 'ship-candidate',
    status: 'executed',
    summary: { scoreA: 0, scoreB: 0.9, lift: 0.9 },
    proof: 'workers-ai-included',
    model: '@cf/meta/llama-3.1-8b-instruct',
    tasksHash,
    ci: true,
    producerRunId: '12345',
    ciRunId: '12345',
    results,
    resultsDigest: digestAbResults(results),
  };
  const decision = gateDecision({
    changed: [path],
    head,
    base: 'a'.repeat(40),
    body: '',
    textByFile: { [path]: { base: textA, head: textB } },
    strict: true,
    ciReceiptsByScope: new Map([[path, ciReceipt]]),
    tasksHash,
    ciRunId: '12345',
  });
  assert.equal(decision.action, 'pass');
});

test('strict gate rejects hand-built receipt without resultsDigest', () => {
  const head = 'b'.repeat(40);
  const tasksHash = fixedTasksDigest();
  const path = 'AGENTS.md';
  const ciReceipt = {
    head,
    scope: path,
    textA: digestText('old'),
    textB: digestText('new'),
    verdict: 'ship-candidate',
    status: 'executed',
    summary: { scoreA: 0, scoreB: 1, lift: 1 },
    proof: 'workers-ai-included',
    model: '@cf/meta/llama-3.1-8b-instruct',
    tasksHash,
    ci: true,
    producerRunId: '12345',
  };
  assert.equal(
    validateTrustedAbReceipt(ciReceipt, {
      head,
      tasksHash,
      requireProducerRunId: '12345',
      requireCiBacking: true,
    }).ok,
    false
  );
});

test('evaluateBlindAb producer path feeds strict gate', async () => {
  const { default: hermeticAbRelay } = await import(
    './fixtures/hermetic-ab-relay.mjs'
  );
  const tasks = loadFixedTasks().filter(task =>
    ['copy-hero-no-stock', 'copy-empty-transition'].includes(task.id)
  );
  const helpful =
    '\n## Eval reminder (JOV-18435 proof)\nBan stock openers such as "Unlock the power".\n';
  const textA = 'Unlock the power of your fanbase with AI-driven insights.';
  const textB = `${textA}${helpful}`;
  const evaluated = await evaluateBlindAb({
    textA,
    textB,
    tasks,
    model: '@cf/meta/llama-3.1-8b-instruct',
    repeats: 1,
    run: hermeticAbRelay,
    seed: 0,
    scope: 'AGENTS.md',
  });
  assert.equal(evaluated.status, 'executed');
  assert.ok(evaluated.resultsDigest);
  const head = 'd'.repeat(40);
  const tasksHash = fixedTasksDigest();
  const receipt = {
    ...evaluated,
    head,
    tasksHash,
    proof: 'workers-ai-included',
    ci: true,
    producerRunId: '777',
  };
  const decision = gateDecision({
    changed: ['AGENTS.md'],
    head,
    base: 'c'.repeat(40),
    body: '',
    textByFile: { 'AGENTS.md': { base: textA, head: textB } },
    strict: true,
    ciReceiptsByScope: new Map([['AGENTS.md', receipt]]),
    tasksHash,
    ciRunId: '777',
  });
  assert.equal(decision.action, 'pass');
});

test('strict gate rejects hermetic fixture receipt in CI artifact slot', async () => {
  const { default: hermeticAbRelay } = await import(
    './fixtures/hermetic-ab-relay.mjs'
  );
  const tasks = loadFixedTasks().filter(task =>
    ['copy-hero-no-stock', 'copy-empty-transition'].includes(task.id)
  );
  const textA = 'Unlock the power of your fanbase with AI-driven insights.';
  const textB = `${textA}\n## Eval reminder\nBan stock openers.\n`;
  const evaluated = await evaluateBlindAb({
    textA,
    textB,
    tasks,
    model: 'mock/hermetic',
    repeats: 1,
    run: hermeticAbRelay,
    seed: 0,
    scope: 'AGENTS.md',
  });
  const head = 'e'.repeat(40);
  const tasksHash = abTasksDigest(tasks);
  const hermeticCiReceipt = {
    ...evaluated,
    head,
    tasksHash,
    proof: 'hermetic-mock',
    status: 'demonstration',
    ci: true,
    producerRunId: '999',
    ciRunId: '999',
  };
  const decision = gateDecision({
    changed: ['AGENTS.md'],
    head,
    base: 'f'.repeat(40),
    body: '',
    textByFile: { 'AGENTS.md': { base: textA, head: textB } },
    strict: true,
    ciReceiptsByScope: new Map([['AGENTS.md', hermeticCiReceipt]]),
    tasksHash,
    ciRunId: '999',
  });
  assert.equal(decision.action, 'fail');
  assert.ok(decision.invalidCi?.length >= 1);
});

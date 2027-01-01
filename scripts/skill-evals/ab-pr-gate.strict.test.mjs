import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { sparseImportGaps } from '../lib/sparse-checkout-closure.mjs';
import {
  abTasksDigest,
  digestAbResults,
  digestText,
  evaluateBlindAb,
  fixedTasksDigest,
  loadCiAbTasks,
  loadFixedTasks,
} from './ab-blind.mjs';
import { gateDecision } from './ab-pr-gate.mjs';
import { AB_GATE_ARCHIVE_PATHS } from './ab-pr-gate-policy.mjs';
import { validateTrustedAbReceipt } from './ab-receipt.mjs';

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

test('strict gate skips machine-readable canon registries', () => {
  const decision = gateDecision({
    changed: ['canon/automation-registry.jsonl', 'apps/web/a.ts'],
    head: 'b'.repeat(40),
    base: 'a'.repeat(40),
    body: '',
    strict: true,
    ciReceiptsByScope: new Map(),
  });
  assert.equal(decision.action, 'skip');
  assert.deepEqual(decision.scoped, []);
});

test('strict gate still requires a CI receipt for canon markdown', () => {
  const path = 'canon/FLEET.md';
  const decision = gateDecision({
    changed: [path, 'canon/automation-registry.jsonl'],
    head: 'b'.repeat(40),
    base: 'a'.repeat(40),
    body: '',
    textByFile: { [path]: { base: 'old', head: 'new' } },
    strict: true,
    ciReceiptsByScope: new Map(),
  });
  assert.equal(decision.action, 'fail');
  assert.deepEqual(decision.missingCi, [path]);
  assert.deepEqual(decision.scoped, [path]);
});

test('strict gate accepts CI receipt with capped tasksHash', () => {
  const tasks = loadCiAbTasks(loadFixedTasks());
  const tasksHash = abTasksDigest(tasks);
  const path = 'AGENTS.md';
  const head = 'b'.repeat(40);
  const textA = 'old';
  const textB = 'new';
  const results = [
    {
      id: tasks[0].id,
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
    model: '@cf/zai-org/glm-5.3',
    tasksHash,
    ci: true,
    producerRunId: '12345',
    ciRunId: '12345',
    results,
    resultsDigest: digestAbResults(results),
  };
  const wrongDigest = gateDecision({
    changed: [path],
    head,
    base: 'a'.repeat(40),
    body: '',
    textByFile: { [path]: { base: textA, head: textB } },
    strict: true,
    ciReceiptsByScope: new Map([[path, ciReceipt]]),
    tasksHash: fixedTasksDigest(),
    ciRunId: '12345',
  });
  assert.equal(wrongDigest.action, 'fail');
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

test('trusted policy archive paths close imports for blind A/B runners', () => {
  const root = resolve(import.meta.dirname, '../..');
  for (const entry of [
    'scripts/skill-evals/ab-pr-gate.mjs',
    'scripts/skill-evals/ab-pr-gate-ci.mjs',
    'scripts/skill-evals/ab-pr-gate-merge-group.mjs',
  ]) {
    const gaps = sparseImportGaps(
      root,
      AB_GATE_ARCHIVE_PATHS,
      'ab-gate-archive',
      [entry]
    );
    assert.deepEqual(gaps, [], `${entry}: ${gaps.join('; ')}`);
  }
});

test('PR Size Guard materializes AB policy only via base git archive', () => {
  const workflow = readFileSync(
    resolve('.github/workflows/pr-size-guard.yml'),
    'utf8'
  );
  const start = workflow.indexOf(
    'Materialize trusted skill/rule A/B gate policy'
  );
  assert.ok(start >= 0);
  const block = workflow.slice(start, start + 1600);
  assert.match(
    block,
    /git archive "\$PR_BASE_SHA"/,
    'must archive from trusted base SHA only'
  );
  assert.doesNotMatch(
    block,
    /node scripts\/skill-evals\/ab-pr-gate-policy\.mjs/,
    'must not run materializer from PR head checkout'
  );
  assert.doesNotMatch(
    block,
    /policy_root="\$GITHUB_WORKSPACE"/,
    'must not fall back to PR head checkout for policy root'
  );
  assert.doesNotMatch(
    block,
    /git show "\$PR_HEAD_SHA:/,
    'must not overlay PR-head helpers into the trusted policy tree'
  );
  assert.doesNotMatch(
    block,
    /ab-ci-relay-emulator\.mjs/,
    'must not bootstrap the canned relay emulator from the PR head'
  );
  assert.match(
    block,
    /trusted_writer=/,
    'must gate Workers AI writer on trusted base archive'
  );
  const writerStart = workflow.indexOf(
    'Write skill or rule blind A/B CI receipts'
  );
  assert.ok(writerStart >= 0);
  const writerBlock = workflow.slice(writerStart, writerStart + 1200);
  assert.match(
    writerBlock,
    /timeout-minutes:\s*8/,
    'blind A/B writer must have its own step timeout'
  );
  assert.match(
    writerBlock,
    /AB_CI_BUDGET_MS/,
    'blind A/B writer must set a wall-clock budget'
  );
  assert.match(
    writerBlock,
    /AB_CI_RELAY_TIMEOUT_MS/,
    'blind A/B writer must cap per-relay wait'
  );
  assert.match(
    writerBlock,
    /WORKERS_AI_TOKEN/,
    'blind A/B writer must use included Workers AI capacity'
  );
  assert.doesNotMatch(
    writerBlock,
    /AB_CI_RELAY_MODE:\s*emulate/,
    'blind A/B writer must not accept canned relay answers as CI evidence'
  );
  for (const path of AB_GATE_ARCHIVE_PATHS) {
    assert.ok(
      block.includes(path),
      `pr-size-guard archive missing ${path}; keep in sync with ab-pr-gate-policy.mjs`
    );
  }
});

test('merge-group A/B receipt download uses the repo download-artifact pin', () => {
  const workflow = readFileSync(
    resolve('.github/workflows/pr-size-guard.yml'),
    'utf8'
  );
  const start = workflow.indexOf(
    'Download blind A/B CI receipts (merge group)'
  );
  assert.ok(start >= 0);
  const block = workflow.slice(start, start + 500);
  assert.match(
    block,
    /uses: actions\/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8\.0\.2/
  );
  assert.doesNotMatch(
    block,
    /036e459bf4ccec0c6da5726cf9132f03640e6575/,
    'unresolvable v7.0.2 SHA ejects every merge group at Workflow Load Guard setup'
  );
});

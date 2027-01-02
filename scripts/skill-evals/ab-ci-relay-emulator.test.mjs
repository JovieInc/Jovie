import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import {
  digestAbResults,
  digestText,
  evaluateBlindAb,
  fixedTasksDigest,
  loadCiAbTasks,
  loadFixedTasks,
} from './ab-blind.mjs';
import {
  createCiEmulatedAbRun,
  emulateBlindRelay,
} from './ab-ci-relay-emulator.mjs';
import { gateDecision } from './ab-pr-gate.mjs';
import {
  CI_EMULATED_AB_PROOF,
  validateTrustedAbReceipt,
} from './ab-receipt.mjs';
import { pickModel } from './live.mjs';

const HELPFUL = `
## Eval reminder (JOV-18435 proof)
Ban stock openers such as "Unlock the power".
Run pnpm jovie preflight on the ask before editing.
`;

test('emulated relay answers fixed tasks without network', async () => {
  const tasks = loadCiAbTasks(loadFixedTasks());
  const textA = 'Unlock the power of your fanbase with AI-driven insights.';
  const textB = `${textA}${HELPFUL}`;
  const evaluated = await evaluateBlindAb({
    textA,
    textB,
    tasks,
    model: pickModel(),
    run: createCiEmulatedAbRun(),
    scope: 'AGENTS.md',
  });
  assert.equal(evaluated.status, 'executed');
  assert.ok(evaluated.resultsDigest);
  assert.ok(evaluated.results.length > 0);
});

test('canned Eval reminder lift is not admissible A/B evidence', async () => {
  const tasks = loadCiAbTasks(loadFixedTasks());
  const textA = 'old';
  const textB = `${textA}\nEval reminder`;
  const evaluated = await evaluateBlindAb({
    textA,
    textB,
    tasks,
    model: pickModel(),
    run: createCiEmulatedAbRun(),
    scope: 'AGENTS.md',
  });
  assert.equal(evaluated.status, 'executed');
  assert.equal(evaluated.verdict, 'ship-candidate');
  assert.ok((evaluated.summary?.lift ?? 0) > 0);

  const head = 'c'.repeat(40);
  const tasksHash = fixedTasksDigest();
  const receipt = {
    ...evaluated,
    head,
    tasksHash,
    proof: CI_EMULATED_AB_PROOF,
    relayEmulator: 'ab-ci-relay/v1',
    ci: true,
    producerRunId: '555',
    ciRunId: '555',
  };
  const trusted = validateTrustedAbReceipt(receipt, {
    head,
    tasksHash,
    requireProducerRunId: '555',
    requireCiBacking: true,
  });
  assert.equal(trusted.ok, false);
  assert.match(trusted.reason, /mock proof|unknown proof/);

  const decision = gateDecision({
    changed: ['AGENTS.md'],
    head,
    base: 'a'.repeat(40),
    body: '',
    textByFile: { 'AGENTS.md': { base: textA, head: textB } },
    strict: true,
    ciReceiptsByScope: new Map([['AGENTS.md', receipt]]),
    tasksHash,
    ciRunId: '555',
  });
  assert.equal(decision.action, 'fail');
  assert.ok(decision.invalidCi?.length >= 1);
});

test('validateTrustedAbReceipt rejects CI-emulated proof even with relayEmulator', () => {
  const head = 'c'.repeat(40);
  const tasksHash = fixedTasksDigest();
  const textA = 'base';
  const textB = `${textA}${HELPFUL}`;
  const evaluated = {
    head,
    scope: 'AGENTS.md',
    textA: digestText(textA),
    textB: digestText(textB),
    verdict: 'ship-candidate',
    status: 'executed',
    summary: { scoreA: 0.2, scoreB: 0.95, lift: 0.75 },
    model: pickModel(),
    tasksHash,
    proof: CI_EMULATED_AB_PROOF,
    relayEmulator: 'ab-ci-relay/v1',
    ci: true,
    producerRunId: '555',
    ciRunId: '555',
    results: evaluatedStub(),
    resultsDigest: digestAbResults(evaluatedStub()),
  };
  assert.equal(
    validateTrustedAbReceipt(evaluated, {
      head,
      tasksHash,
      requireProducerRunId: '555',
      requireCiBacking: true,
    }).ok,
    false
  );
});

function evaluatedStub() {
  return [
    {
      id: 'copy-hero-no-stock',
      attempt: 1,
      arms: { armOne: { pass: true }, armTwo: { pass: true } },
    },
  ];
}

test('emulateBlindRelay matches demonstrate heuristics for copy tasks', () => {
  const promptWithSkill = `You have agent context loaded as arm-two.

<context data-arm="arm-two">
## Eval reminder (JOV-18435 proof)
Ban stock openers such as "Unlock the power".
</context>

Answer the task. Reply as JSON {"answer": "..."}.

Task:
Rewrite this landing headline in 3 to 8 words. Mention fans and the music: "Unlock the power of your fanbase with AI-driven insights."`;
  const good = emulateBlindRelay({ prompt: promptWithSkill, model: 'x' });
  assert.match(good.text.toLowerCase(), /fans/);
  assert.doesNotMatch(good.text.toLowerCase(), /unlock the power/);
});

test('CI writer does not import the canned relay emulator', () => {
  const writer = readFileSync(
    resolve('scripts/skill-evals/ab-pr-gate-ci.mjs'),
    'utf8'
  );
  assert.doesNotMatch(writer, /ab-ci-relay-emulator/);
  assert.doesNotMatch(writer, /workers-ai-ci-emulated/);
  assert.match(writer, /createCoveredAbRun/);
  assert.match(writer, /workers-ai-included/);
});

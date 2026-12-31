import assert from 'node:assert/strict';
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
  AB_CI_RELAY_EMULATOR_ID,
  createCiEmulatedAbRun,
  emulateBlindRelay,
  isCiEmulatedRelayMode,
} from './ab-ci-relay-emulator.mjs';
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

test('CI defaults to emulated relay in GitHub Actions', () => {
  assert.equal(
    isCiEmulatedRelayMode({ GITHUB_ACTIONS: 'true', AB_CI_RELAY_MODE: '' }),
    true
  );
  assert.equal(
    isCiEmulatedRelayMode({ GITHUB_ACTIONS: 'true', AB_CI_RELAY_MODE: 'live' }),
    false
  );
});

test('emulated relay answers fixed tasks without network', async () => {
  const tasks = loadCiAbTasks(loadFixedTasks());
  const textA = 'Unlock the power of your fanbase with AI-driven insights.';
  const textB = `${textA}${HELPFUL}`;
  const ciEnv = { AB_CI_RELAY_MODE: 'emulate' };
  const evaluated = await evaluateBlindAb({
    textA,
    textB,
    tasks,
    model: pickModel(),
    run: createCiEmulatedAbRun(ciEnv),
    scope: 'AGENTS.md',
  });
  assert.equal(evaluated.status, 'executed');
  assert.ok(evaluated.resultsDigest);
  assert.ok(evaluated.results.length > 0);
});

test('validateTrustedAbReceipt accepts CI-emulated proof with relayEmulator', () => {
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
    relayEmulator: AB_CI_RELAY_EMULATOR_ID,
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
    true
  );
  assert.equal(
    validateTrustedAbReceipt(
      { ...evaluated, relayEmulator: 'other' },
      { head, tasksHash, requireProducerRunId: '555', requireCiBacking: true }
    ).ok,
    false
  );
  assert.equal(
    validateTrustedAbReceipt(
      { ...evaluated, ci: false },
      { head, tasksHash, requireProducerRunId: '555', requireCiBacking: true }
    ).ok,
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

import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runApprovalEscalationCheck } from '../../approval-escalation-check.mjs';
import {
  escalate,
  recordAnswer,
  scanDirectTimPings,
  validateLedger,
} from '../approval-escalation.mjs';
import {
  loadDomainOwners,
  loadOwnershipRoles,
  validateDomainOwners,
} from '../domain-owners.mjs';
import { appendFactoryEvent, hopEvent } from '../factory-event-store.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

test('committed domain-owner registry is sound', () => {
  assert.deepEqual(
    validateDomainOwners(loadDomainOwners(root), loadOwnershipRoles(root)),
    []
  );
});

test('committed ladder check passes on this tree', () => {
  assert.deepEqual(
    runApprovalEscalationCheck({ root, body: '', addedLines: [] }),
    []
  );
});

test('domain owner answers before any later hop', async () => {
  const hops = [];
  const result = await escalate('Is this CI lane owned by Gem?', 'ci', {
    root,
    now: '2026-12-30T19:00:00.000Z',
    ownerAnswer: 'yes',
    store: {
      append(event) {
        hops.push(event);
      },
    },
  });
  assert.equal(result.answeredBy, 'domain-owner');
  assert.equal(result.hops.length, 1);
  assert.equal(result.hops[0].hop, 'domain-owner');
  assert.equal(hops.length, 1);
});

function fakeCapy(answers) {
  return {
    async listModels() {
      return {
        items: answers.models ?? [
          { id: answers.gptId, route: 'member_seat', billing: 'subscription' },
        ],
      };
    },
    async ask(input) {
      if (answers.byModel?.[input.model]) {
        return { answer: answers.byModel[input.model], threadId: 'thr_test' };
      }
      return { answer: answers.answer ?? null, threadId: 'thr_test' };
    },
  };
}

test('frontier hop answers through Capy GPT without reaching Tim', async () => {
  const { capyModelId, loadCapacityFamilies } = await import(
    '../capy-frontier-hop.mjs'
  );
  const gptId = capyModelId(loadCapacityFamilies(root), 'openai:sol');
  const result = await escalate(
    'Need a new merge-queue policy',
    'merge-queue',
    {
      root,
      now: '2026-12-30T19:00:00.000Z',
      store: { append() {} },
      capy: fakeCapy({ gptId, answer: 'Keep the current merge-queue policy.' }),
    }
  );
  const frontier = result.hops.find(hop => hop.hop === 'frontier');
  assert.equal(frontier?.outcome, 'answered');
  assert.equal(result.answeredBy, 'frontier');
  assert.equal(result.answer, 'Keep the current merge-queue policy.');
  assert.equal(
    result.hops.some(hop => hop.hop === 'tim'),
    false
  );
});

test('missing Capy trigger records exact gaps and continues the ladder', async () => {
  const result = await escalate(
    'Need a new merge-queue policy',
    'merge-queue',
    {
      root,
      now: '2026-12-30T19:00:00.000Z',
      env: {},
      githubLogin: 'cursor',
      store: { append() {} },
    }
  );
  const frontier = result.hops.find(hop => hop.hop === 'frontier');
  assert.equal(frontier?.outcome, 'unreachable');
  assert.match(result.frontierMissing.join('\n'), /CAPY_API_KEY is unset/);
  assert.match(result.frontierMissing.join('\n'), /itstimwhite/);
  assert.match(result.frontierMissing.join('\n'), /@capy review/);
  assert.equal(result.blocked, true);
  assert.equal(result.reason, 'tim-not-allowed');
});

test('Opus is secondary only on an included Capy seat', async () => {
  const { capyModelId, loadCapacityFamilies } = await import(
    '../capy-frontier-hop.mjs'
  );
  const families = loadCapacityFamilies(root);
  const gptId = capyModelId(families, 'openai:sol');
  const opusId = capyModelId(families, 'anthropic:opus');
  const included = await escalate('Need a frontier second opinion', 'ops', {
    root,
    now: '2026-12-30T19:00:00.000Z',
    store: { append() {} },
    capy: fakeCapy({
      models: [
        { id: gptId, route: 'member_seat', billing: 'subscription' },
        { id: opusId, route: 'member_seat', billing: 'subscription' },
      ],
      byModel: { [opusId]: 'Opus answered on the included seat.' },
    }),
  });
  assert.equal(included.answeredBy, 'frontier');
  assert.equal(included.answer, 'Opus answered on the included seat.');

  const metered = await escalate('Need a frontier second opinion', 'ops', {
    root,
    now: '2026-12-30T19:00:00.000Z',
    store: { append() {} },
    capy: fakeCapy({
      models: [
        { id: gptId, route: 'member_seat', billing: 'subscription' },
        { id: opusId, route: 'credits', billing: 'capy-credits' },
      ],
      byModel: { [opusId]: 'should not be used' },
    }),
  });
  assert.equal(metered.answeredBy, null);
  assert.match(
    metered.frontierMissing.join('\n'),
    /not reachable on a Capy subscription seat/
  );
});

test('chatgpt-codex-connector is refused for the frontier hop', async () => {
  const result = await escalate('Need a frontier answer', 'ops', {
    root,
    now: '2026-12-30T19:00:00.000Z',
    via: 'chatgpt-codex-connector',
    store: { append() {} },
    capy: fakeCapy({ answer: 'should not run' }),
  });
  const frontier = result.hops.find(hop => hop.hop === 'frontier');
  assert.equal(frontier?.outcome, 'forbidden-via');
  assert.equal(result.answeredBy, null);
});

test('Tim is reached only for allowed reasons, through Ovie', async () => {
  const result = await escalate('Can we buy a new runner pool?', 'spend', {
    root,
    now: '2026-12-30T19:00:00.000Z',
    env: {},
    store: { append() {} },
  });
  assert.equal(result.timAsk?.reason, 'spend');
  assert.equal(result.timAsk?.channel, 'ovie');
  assert.equal(result.timAsk?.blocking, false);
});

test('foundations and taste stay with the domain owner unless true taste', async () => {
  const held = await escalate('Should this token stay Noir Ion?', 'taste', {
    root,
    now: '2026-12-30T19:00:00.000Z',
    foundationsFirst: true,
    env: {},
    store: { append() {} },
  });
  assert.equal(held.reason, 'domain-owner-unanswered');
  assert.equal(
    held.hops.some(hop => hop.hop === 'tim'),
    false
  );

  const taste = await escalate('Is this the founder look?', 'taste', {
    root,
    now: '2026-12-30T19:00:00.000Z',
    trueTaste: true,
    env: {},
    store: { append() {} },
  });
  assert.equal(taste.timAsk?.reason, 'unique-context');
});

test('hop events use the CAMT-87 seam when no store is landed', async () => {
  const event = hopEvent({
    hop: 'domain-owner',
    domain: 'ci',
    question: 'q',
    outcome: 'unanswered',
    owner: 'gem-ci-repair',
    firstSeen: '2026-12-30T19:00:00.000Z',
  });
  const written = await appendFactoryEvent(event, { root });
  assert.equal(written.landed, false);
  assert.equal(written.seam, 'camt-87-factory-failure-store');
  assert.equal(written.event.schema, 'jovie.approval-escalation-hop/v1');
});

test('twice-answered questions must be codified and the count is shrink-only', () => {
  const ledger = {
    schema: 'jovie-approval-escalation-ledger/v1',
    openEscalations: 0,
    questions: {},
  };
  recordAnswer(ledger, 'same question');
  recordAnswer(ledger, 'same question');
  const problems = validateLedger(ledger, { openEscalations: 0 });
  assert.match(problems.join('\n'), /answered twice/);

  recordAnswer(ledger, 'same question', {
    kind: 'check',
    path: 'scripts/approval-escalation-check.mjs',
  });
  assert.deepEqual(validateLedger(ledger, { openEscalations: 1 }), []);

  const grown = validateLedger(
    { ...ledger, openEscalations: 3 },
    { openEscalations: 1 }
  );
  assert.match(grown.join('\n'), /grew past shrink-only/);
});

test('direct Tim pings fail without a ladder receipt', () => {
  const problems = scanDirectTimPings({
    body: 'Please ask Tim whether this ships.',
    addedLines: [{ file: 'AGENTS.md', line: 'ping Tim about the copy' }],
  });
  assert.equal(problems.length, 2);

  assert.deepEqual(
    scanDirectTimPings({
      body: 'Escalation-ladder: taste tim unique-context\nAsk Tim only after the ladder.',
      addedLines: [],
    }),
    []
  );
});

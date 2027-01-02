import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  blueNoteSteerMessage,
  classifyBlueNote,
  decide,
  emptyState,
  factoryFailureFingerprint,
  MAX_BLUE_AUTO_STEERS,
} from './captain-watchdog.mts';
import {
  act,
  askTextFromMessages,
  askTextFromThread,
  mergeRoster,
} from './captain-watchdog-run.mts';

const fixtures = JSON.parse(
  readFileSync(new URL('./captain-watchdog.json', import.meta.url), 'utf8')
).blueNoteCases;

/** @param {Partial<import('./captain-watchdog.mts').Captain>} overrides
 * @returns {import('./captain-watchdog.mts').Captain}
 */
function captain(overrides = {}) {
  return {
    name: 'Worker',
    thread: 'JOVI-999',
    charter: 'JOV-17329',
    status: 'waiting',
    model: null,
    failure: null,
    updatedAt: '2026-12-31T12:00:00.000Z',
    openAsks: 1,
    needsYou: true,
    awaitingCi: 0,
    queued: false,
    lastMovementAt: null,
    openCharterWork: 1,
    nextLane: null,
    ...overrides,
  };
}

test('every recorded blue-note fixture classifies as recorded', () => {
  for (const c of fixtures) {
    const result = classifyBlueNote({ needsYou: true, askText: c.askText });
    assert.equal(result.bucket, c.bucket, c.askText.slice(0, 80));
    if (result.bucket !== 'none')
      assert.equal(result.kind, c.kind, c.askText.slice(0, 80));
  }
});

test('only an identified routine ask can steer; reserved and ambiguous asks stop', () => {
  const cases = [
    [
      'Install Playwright WebKit and change firewall settings.',
      'live_host_security',
    ],
    ['Create a Python venv using the production API key.', 'secrets'],
    ['QUEUE_FREEZE is on, and I need to send a customer email.', 'outbound'],
    [
      "I won't skip checks. Please change network settings for Playwright.",
      'live_host_security',
    ],
    [
      "I won't change network settings. Please install Playwright WebKit.",
      'playwright_browser',
    ],
    ["Please don't install Playwright WebKit.", 'unknown_stop'],
    ["I won't change network settings.", 'unknown_stop'],
    [
      'Install Playwright WebKit and approve the other request.',
      'unknown_stop',
    ],
    ['Can you approve this? Python was mentioned earlier.', 'unknown_stop'],
    ['Provide a working test environment on Gem.', 'unknown_stop'],
    ['Provide an approved environment for production data.', 'production_data'],
    ['', 'unknown_stop'],
  ];
  for (const [askText, kind] of cases) {
    const result = classifyBlueNote({ needsYou: true, askText });
    assert.equal(
      result.bucket,
      kind === 'playwright_browser' ? 'routine' : 'tim_stop',
      askText
    );
    assert.ok('kind' in result);
    assert.equal(result.kind, kind, askText);
  }
  assert.equal(
    classifyBlueNote({
      needsYou: true,
      askText: 'Install Playwright WebKit.',
      failureText: 'Missing credential',
    }).bucket,
    'tim_stop'
  );
  const mixed = classifyBlueNote({
    needsYou: true,
    askText: askTextFromThread({
      ask: {
        title: 'Install Playwright WebKit.',
        text: 'Install Playwright WebKit.',
        message: 'Change the firewall settings so the tests can run.',
      },
    }),
  });
  assert.ok(mixed.bucket === 'tim_stop');
  assert.equal(mixed.kind, 'live_host_security');
});

test('gem test-environment ask auto-steers twice then waits', () => {
  const text = fixtures[0].askText;
  let state = emptyState();
  const actions = [];
  for (let i = 0; i < MAX_BLUE_AUTO_STEERS + 1; i++) {
    const r = decide(
      {
        now: `2026-12-31T1${i}:00:00.000Z`,
        captains: [
          captain({ askText: text, ask: { key: 'a1', kind: 'conversation' } }),
        ],
      },
      state
    );
    state = r.state;
    actions.push(r.decisions[0]?.action ?? 'none');
  }
  assert.deepEqual(actions, ['steer', 'steer', 'wait']);
  assert.match(
    blueNoteSteerMessage('JOVI-999', {
      bucket: 'routine',
      kind: 'test_environment',
      summary: 'x',
    }),
    /agent:read|agent-browser/
  );
});

test('ordinary waits never escalate based on incidental message text', () => {
  const captains = [
    captain({
      needsYou: false,
      openAsks: 0,
      askText: 'The PR was blocked by a stale check.',
    }),
  ];
  const run = decide(
    { now: '2026-12-31T12:00:00.000Z', captains },
    emptyState()
  );
  assert.equal(run.decisions[0]?.outcome, 'ok');
  assert.equal(run.decisions[0]?.kind, 'waiting_on_tim');
  assert.equal(run.decisions[0]?.action, 'none');
});

test('a credit pause stays retryable until Linear confirms the same fingerprint', async () => {
  const askText = fixtures.find(c => c.kind === 'paid_credits').askText;
  const captains = [
    captain({ askText, ask: { key: 'credits', kind: 'credits' } }),
  ];
  let state = emptyState();
  const fingerprint = factoryFailureFingerprint('JOVI-999', 'credits');
  const attempts = [
    { ok: false, reason: 'linear_rate_limited', status: 429 },
    { ok: true, action: 'dry-run', reason: 'missing_linear_api_key' },
    { ok: true, action: 'created', id: 'mock-issue' },
  ];
  for (const [i, result] of attempts.entries()) {
    const now = `2026-12-31T1${i}:00:00.000Z`;
    const run = decide({ now, captains }, state);
    assert.equal(run.decisions[0]?.action, 'factory_failure');
    assert.equal(run.decisions[0]?.outcome, 'waiting_on_tim');
    assert.equal(run.state.captains['JOVI-999'].alerted, false);
    const [message] = await act(
      run.decisions,
      { now, breakerTripped: false, rollup: null, models: {} },
      {
        send: async () => assert.fail('unexpected steer'),
        status: async () => assert.fail('unexpected status read'),
        incident: async () => assert.fail('unexpected legacy incident'),
        comment: async () => assert.fail('unexpected roll-up'),
        async factoryFailure(d) {
          assert.equal(d.factoryFailure?.needsTim, true);
          assert.equal(d.factoryFailure?.fingerprint, fingerprint);
          return result;
        },
      },
      run.state
    );
    const confirmed = result.action === 'created';
    assert.equal(run.state.captains['JOVI-999'].alerted, confirmed);
    assert.equal(
      run.decisions[0]?.outcome,
      confirmed ? 'alerted' : 'waiting_on_tim'
    );
    assert.match(
      message,
      confirmed ? /emitted/ : new RegExp(`${result.reason}.*will retry`)
    );
    state = JSON.parse(JSON.stringify(run.state));
  }
  const next = decide({ now: '2026-12-31T13:00:00.000Z', captains }, state);
  assert.equal(next.decisions[0]?.action, 'wait');
});

test('askTextFromMessages finds the latest needs-you body', () => {
  const text = askTextFromMessages([
    { source: 'user', text: 'Needs you: Install Playwright WebKit.' },
    {
      source: 'assistant',
      text: 'Needs you: Provide a working test environment on gem for WebKit 2287.',
    },
  ]);
  assert.match(text, /WebKit 2287/);
});

test('mergeRoster dedupes captains and factory threads', () => {
  const merged = mergeRoster({
    captains: [{ name: 'A', thread: 'JOVI-1', charter: 'JOV-1' }],
    factoryThreads: [
      { name: 'B', thread: 'JOVI-2', charter: null },
      { name: 'A', thread: 'JOVI-1', charter: null },
    ],
  });
  assert.deepEqual(
    merged.map(r => r.thread),
    ['JOVI-1', 'JOVI-2']
  );
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { type Captain, decide, emptyState } from './captain-watchdog.mts';
import {
  blueNoteSteerMessage,
  classifyBlueNote,
  factoryFailureFingerprint,
  MAX_BLUE_AUTO_STEERS,
} from './captain-watchdog-blue-note.mts';
import { askTextFromMessages, mergeRoster } from './captain-watchdog-run.mts';

const fixtures = JSON.parse(
  readFileSync(new URL('./captain-watchdog.json', import.meta.url), 'utf8')
).blueNoteCases as {
  askText: string;
  bucket: string;
  kind: string;
}[];

function captain(overrides: Partial<Captain> = {}): Captain {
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

test('gem test-environment ask auto-steers twice then waits', () => {
  const text = fixtures[0].askText;
  let state = emptyState();
  const actions: string[] = [];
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

test('credit pause emits factory_failure once', () => {
  const text = fixtures.find(c => c.kind === 'paid_credits')!.askText;
  const first = decide(
    {
      now: '2026-12-31T12:00:00.000Z',
      captains: [
        captain({ askText: text, ask: { key: 'credits', kind: 'credits' } }),
      ],
    },
    emptyState()
  );
  assert.equal(first.decisions[0]?.action, 'factory_failure');
  assert.equal(first.decisions[0]?.factoryFailure?.needsTim, true);
  assert.equal(
    first.decisions[0]?.factoryFailure?.fingerprint,
    factoryFailureFingerprint('JOVI-999', 'credits')
  );
  const second = decide(
    {
      now: '2026-12-31T13:00:00.000Z',
      captains: [
        captain({ askText: text, ask: { key: 'credits', kind: 'credits' } }),
      ],
    },
    first.state
  );
  assert.equal(second.decisions[0]?.action, 'wait');
});

test('askTextFromMessages finds the latest needs-you body', () => {
  const text = askTextFromMessages([
    { source: 'user', text: 'keep going' },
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

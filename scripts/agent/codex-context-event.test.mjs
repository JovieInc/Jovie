import assert from 'node:assert/strict';
import test from 'node:test';
import { codexContextEvent } from './codex-context-event.mjs';

const timestamp = '2026-12-06T07:00:00.000Z';
/** @param {unknown} info */
const tokenCount = info => ({
  type: 'event_msg',
  timestamp,
  payload: { type: 'token_count', info },
});
/** @param {...unknown} rows */
const rollout = (...rows) => rows.map(row => JSON.stringify(row)).join('\n');
/** @param {number} used @param {number | null} max */
const usage = (used, max) => ({
  last_token_usage: { total_tokens: used },
  total_token_usage: { total_tokens: 950_000 },
  model_context_window: max,
});

test('emits the latest session-reported context and ignores cumulative usage and text', () => {
  const input = rollout(
    tokenCount(usage(120_000, 200_000)),
    tokenCount(usage(140_000, 200_000)),
    tokenCount(null),
    {
      type: 'response_item',
      payload: { content: 'I have 0 tokens in context.' },
    }
  );
  assert.deepEqual(codexContextEvent(input, 'thread-1'), {
    threadId: 'thread-1',
    event: 'session_usage',
    at: timestamp,
    contextUsed: 140_000,
    contextMax: 200_000,
  });
});

test('never substitutes an older model window when current telemetry is incomplete', () => {
  const input = rollout(
    tokenCount(usage(150_000, 200_000)),
    tokenCount(usage(5_000, null))
  );
  assert.equal(codexContextEvent(input, 'thread-1'), null);
  assert.equal(codexContextEvent(rollout(tokenCount(null)), 'thread-1'), null);
});

test('identifies malformed rollout input without printing transcript content', () => {
  assert.throws(
    () => codexContextEvent('\ninvalid-json', 'thread-1'),
    /^Error: Invalid Codex rollout JSON on line 2$/
  );
});

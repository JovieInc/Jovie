// ci-lane: script-contract-node group=prod-db-session-guard
// Run: node --test .claude/hooks/session-budget.test.mjs
// Eval for lane G (JOV-16737): a synthetic over-budget session triggers exactly
// one alert and one handoff request; later turns trigger nothing until the
// session doubles the ceiling, which triggers exactly one escalation.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { decide, loadConfig, measureTranscript, priceFor, runHook } from './session-budget.mjs';

const HOOK = resolve(import.meta.dirname, 'session-budget.mjs');
const config = loadConfig();

// One assistant API message, written the way Claude Code does: one line per
// content block, usage repeated on each.
function assistant(id, usage, { model = 'claude-opus-5-5', blocks = 2, sidechain = false } = {}) {
  return Array.from({ length: blocks }, () =>
    JSON.stringify({ type: 'assistant', isSidechain: sidechain, message: { id, model, usage } }),
  );
}
const turn = (id, cached, output = 2000) =>
  assistant(id, { input_tokens: 50, cache_read_input_tokens: cached, cache_creation_input_tokens: 0, output_tokens: output });

function session(lines) {
  const dir = mkdtempSync(join(tmpdir(), 'session-budget-'));
  const transcript = join(dir, 'transcript.jsonl');
  writeFileSync(transcript, `${[JSON.stringify({ type: 'user', message: { content: 'hi' } }), ...lines].join('\n')}\n`);
  return { dir, transcript, append: (more) => writeFileSync(transcript, `${readFileSync(transcript, 'utf8')}${more.join('\n')}\n`) };
}

const ledger = (dir) =>
  readFileSync(join(dir, 'state', 'ledger.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));

function hook(s, extra = {}, env = {}) {
  const res = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ session_id: 'synthetic-1', transcript_path: s.transcript, cwd: '/x/jovie', hook_event_name: 'Stop', stop_hook_active: false, ...extra }),
    encoding: 'utf8',
    env: { PATH: process.env.PATH, SESSION_BUDGET_DIR: join(s.dir, 'state'), ...env },
  });
  assert.equal(res.status, 0, res.stderr);
  return res.stdout.trim() ? JSON.parse(res.stdout) : null;
}

test('prices from the repo model map; unknown models price high, never zero', () => {
  const opus = priceFor('claude-opus-5-5', config);
  assert.deepEqual(opus, { key: 'claude-opus-5.5', rates: { input: 4, output: 20, cacheRead: 0.2 }, known: true });
  assert.equal(priceFor('claude-opus-5-20260101', config).key, 'claude-opus-5');
  assert.deepEqual(priceFor('claude-opus-5-5[1m]', config), opus);
  assert.equal(priceFor('claude-opus-5', config).rates.cacheRead, 0.5);
  const unknown = priceFor('claude-new-9', config);
  assert.equal(unknown.known, false);
  assert.ok(unknown.rates.input >= opus.rates.input);
  assert.ok(unknown.rates.cacheRead > 0);
});

test('counts each API message once and takes context from the latest main-thread turn', () => {
  const m = measureTranscript(
    [...turn('a', 100_000), ...turn('b', 200_000), ...assistant('s', { input_tokens: 999_999 }, { sidechain: true })].join('\n'),
    config,
  );
  assert.equal(m.messages, 3);
  assert.equal(m.contextTokens, 50 + 200_000 + 2000);
  // Opus 5.5: cache read $0.20/MTok, output $20/MTok, input $4/MTok.
  const expected = (300_000 * 0.2 + 4000 * 20 + 100 * 4 + 999_999 * 4) / 1e6;
  assert.ok(Math.abs(m.costUsd - expected) < 1e-9, `${m.costUsd} vs ${expected}`);
});

test('cache writes are priced at the 5m and 1h multipliers', () => {
  const m = measureTranscript(
    assistant('w', { cache_creation: { ephemeral_5m_input_tokens: 1_000_000, ephemeral_1h_input_tokens: 1_000_000 } }).join('\n'),
    config,
  );
  assert.ok(Math.abs(m.costUsd - (4 * 1.25 + 4 * 2)) < 1e-9);
});

test('decide: under, at the ceiling, repeat, escalation', () => {
  assert.equal(decide({ contextTokens: 299_999, costUsd: 19.99 }, {}, config).action, 'none');
  assert.equal(decide({ contextTokens: 300_000, costUsd: 1 }, {}, config).action, 'handoff');
  assert.equal(decide({ contextTokens: 1, costUsd: 20 }, {}, config).action, 'handoff');
  assert.equal(decide({ contextTokens: 450_000, costUsd: 30 }, { tier: 1 }, config).action, 'none');
  assert.equal(decide({ contextTokens: 600_000, costUsd: 1 }, { tier: 1 }, config).action, 'escalate');
  assert.equal(decide({ contextTokens: 900_000, costUsd: 99 }, { tier: 2 }, config).action, 'none');
});

test('eval: a synthetic over-budget session gets exactly one alert and one handoff request', () => {
  const s = session(turn('t1', 120_000));
  assert.equal(hook(s), null, 'under budget: silent');

  s.append(turn('t2', 320_000));
  const first = hook(s);
  assert.equal(first.decision, 'block');
  assert.match(first.reason, /## Handoff v1/);
  assert.match(first.reason, /JOV-16737/, 'no Linear key in env: the session is asked to post the alert');
  assert.match(first.systemMessage, /Handoff requested/);

  // The session writes its handoff and stops again: that stop must pass.
  assert.equal(hook(s, { stop_hook_active: true }), null);
  // A later turn, still over budget but under 2x: nothing new.
  s.append(turn('t3', 340_000));
  assert.equal(hook(s), null);

  let rows = ledger(s.dir);
  assert.equal(rows.length, 1, 'exactly one alert');
  assert.equal(rows[0].action, 'handoff');
  assert.equal(rows[0].contextTokens, 50 + 320_000 + 2000);
  assert.match(rows[0].alertPosted, /^session/);

  // Ignored the request and doubled: exactly one escalation, then silence.
  s.append(turn('t4', 610_000));
  const esc = hook(s);
  assert.equal(esc.decision, 'block');
  assert.match(esc.reason, /second and last request/);
  s.append(turn('t5', 900_000));
  assert.equal(hook(s), null);
  rows = ledger(s.dir);
  assert.deepEqual(rows.map((r) => r.action), ['handoff', 'escalate']);
});

test('cost alone trips the ceiling (the $520 Pen session shape)', () => {
  // Many mid-size turns: context stays under 300K, spend passes $20.
  const lines = [];
  for (let i = 0; i < 400; i++) lines.push(...turn(`c${i}`, 250_000, 500));
  const s = session(lines);
  const out = hook(s);
  assert.equal(out.decision, 'block');
  assert.ok(ledger(s.dir)[0].costUsd >= 20);
  assert.ok(ledger(s.dir)[0].contextTokens < 300_000);
});

test('a direct Linear post goes through the shared client and drops the post-it-yourself step', async () => {
  const s = session(turn('t', 400_000));
  process.env.JOVIE_API_STATE_DIR = join(s.dir, 'api-state');
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ data: { commentCreate: { success: true } } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  const out = await runHook(
    { session_id: 'direct-1', transcript_path: s.transcript, stop_hook_active: false },
    { env: { LINEAR_API_KEY: 'test', SESSION_BUDGET_DIR: join(s.dir, 'state') }, fetchImpl },
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.linear.app/graphql');
  assert.equal(calls[0].body.variables.input.issueId, config.alertIssue.id);
  assert.doesNotMatch(out.reason, /Post this one comment/);
  assert.equal(ledger(s.dir)[0].alertPosted, 'hook');
});

test('a failed Linear post falls back to the session, never silently', async () => {
  const s = session(turn('t', 400_000));
  process.env.JOVIE_API_STATE_DIR = join(s.dir, 'api-state');
  const out = await runHook(
    { session_id: 'down-1', transcript_path: s.transcript, stop_hook_active: false },
    { env: { LINEAR_API_KEY: 'test', SESSION_BUDGET_DIR: join(s.dir, 'state') }, fetchImpl: async () => { throw new Error('down'); } },
  );
  assert.match(out.reason, /Post this one comment on JOV-16737/);
  assert.match(ledger(s.dir)[0].alertPosted, /^session \(linear /);
});

test('bad input never blocks the session', () => {
  const res = spawnSync(process.execPath, [HOOK], { input: 'not json', encoding: 'utf8', env: { PATH: process.env.PATH, SESSION_BUDGET_DIR: mkdtempSync(join(tmpdir(), 'sb-')) } });
  assert.equal(res.status, 0);
  const out = JSON.parse(res.stdout);
  assert.equal(out.decision, undefined);
  assert.match(out.systemMessage, /session-budget hook error/);
  assert.equal(hook(session([]), { transcript_path: '/nope' }), null);
});

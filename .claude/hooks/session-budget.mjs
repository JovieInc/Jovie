#!/usr/bin/env node
// Session cost ceiling (Stop hook). Lane G, JOV-16737.
// Tim (2026-12-06) approved a watcher so no agent session silently balloons:
// past 300K context tokens or $20 cumulative, alert once and ask the session to
// write its handoff and stop so a fresh session resumes. Numbers live in
// session-budget.json; policy in JovieInc/ci canon/AGENT-BUDGET.md.
//
// Event driven: Claude Code runs this at the end of every turn with the
// session's own transcript path. It reads the transcript, never polls.
// It never kills a turn: it blocks one stop, which makes the session continue
// just long enough to write the handoff (canon/HANDOFF.md), then end.
// A hook error never blocks the session, but it is reported, never swallowed.
// api-budget: linear-requests 10/hr - at most two alert comments per session (one per tier), event-driven, never polled.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CONFIG = new URL('./session-budget.json', import.meta.url);
const MODEL_MAP = new URL('../../ops/registry/capacity.json', import.meta.url);

// List prices come from the repo model map, never a copy (canon/MODELS.md).
export function loadFamilies(path = MODEL_MAP) {
  const families = JSON.parse(readFileSync(path, 'utf8')).modelFamilies?.families ?? {};
  return Object.entries(families)
    .filter(([name]) => name.startsWith('anthropic:'))
    .map(([name, f]) => ({
      family: name.slice('anthropic:'.length),
      pattern: new RegExp(f.idPattern),
      prices: new Map(f.members.filter((m) => m.listPrice).map((m) => [m.id, m.listPrice])),
    }));
}

export function loadConfig(path = CONFIG, mapPath = MODEL_MAP) {
  return { ...JSON.parse(readFileSync(path, 'utf8')), families: loadFamilies(mapPath) };
}

const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

// Transcripts carry API ids (hyphen versions, optional date, [1m] tag); the
// map names members with dot versions. Unknown models price at the dearest
// map member and are flagged, never zero.
export function priceFor(model, config) {
  const id = String(model || '')
    .toLowerCase()
    .replace(/\[.*\]$/, '')
    .replace(/-\d{8}$/, '')
    .replace(/^(claude-[a-z]+-\d+)-(\d+)$/, '$1.$2');
  const rates = (family, price) => {
    const version = id.match(family.pattern)?.[1];
    const mult = config.cacheReadMultiplier;
    const cacheRead = mult[`${family.family}@${version}`] ?? mult.default;
    return { input: price.in, output: price.out, cacheRead: price.in * cacheRead };
  };
  for (const family of config.families) {
    if (family.pattern.test(id) && family.prices.has(id)) {
      return { key: id, rates: rates(family, family.prices.get(id)), known: true };
    }
  }
  let dearest = null;
  for (const family of config.families) {
    for (const [key, price] of family.prices) {
      if (!dearest || price.in > dearest.price.in) dearest = { family, key, price };
    }
  }
  return { key: dearest.key, rates: rates(dearest.family, dearest.price), known: false };
}

export function messageCost(usage, model, config) {
  const { rates, known } = priceFor(model, config);
  const mult = config.cacheWriteMultiplier;
  const creation = usage.cache_creation;
  const write1h = n(creation?.ephemeral_1h_input_tokens);
  const write5m = creation ? n(creation.ephemeral_5m_input_tokens) : n(usage.cache_creation_input_tokens);
  const dollars =
    n(usage.input_tokens) * rates.input +
    n(usage.output_tokens) * rates.output +
    n(usage.cache_read_input_tokens) * rates.cacheRead +
    write5m * rates.input * mult['5m'] +
    write1h * rates.input * mult['1h'];
  return { usd: dollars / 1e6, known };
}

const contextOf = (u) =>
  n(u.input_tokens) + n(u.cache_read_input_tokens) + n(u.cache_creation_input_tokens) + n(u.output_tokens);

// Usage repeats on every content-block line of one API message; count each
// message once (last line wins). Context is the latest main-thread message.
export function measureTranscript(text, config) {
  const byMessage = new Map();
  let contextTokens = 0;
  let model = null;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    const msg = entry?.message;
    if (entry?.type !== 'assistant' || !msg?.usage || msg.model === '<synthetic>') continue;
    const key = msg.id || entry.requestId || entry.uuid;
    byMessage.set(key, { usage: msg.usage, model: msg.model });
    if (!entry.isSidechain) {
      contextTokens = contextOf(msg.usage);
      model = msg.model;
    }
  }
  let costUsd = 0;
  const unpriced = new Set();
  for (const { usage, model: m } of byMessage.values()) {
    const c = messageCost(usage, m, config);
    costUsd += c.usd;
    if (!c.known) unpriced.add(m);
  }
  return { contextTokens, costUsd, model, messages: byMessage.size, unpricedModels: [...unpriced] };
}

// Pure decision. tier 1 at the ceiling, tier 2 at escalateMultiple x ceiling.
// Each tier fires once per session; state.tier records the highest one fired.
export function decide(measure, state, config) {
  const { contextTokens, costUsd } = config.ceiling;
  const over = (k) => measure.contextTokens >= contextTokens * k || measure.costUsd >= costUsd * k;
  const tier = over(config.escalateMultiple) ? 2 : over(1) ? 1 : 0;
  if (tier === 0 || tier <= (state.tier ?? 0)) return { action: 'none', tier: state.tier ?? 0 };
  return { action: tier === 1 ? 'handoff' : 'escalate', tier };
}

const kTok = (x) => `${Math.round(x / 1000)}K`;
const usd = (x) => `$${x.toFixed(2)}`;

export function alertText(d, measure, input, config) {
  const what = d.action === 'handoff' ? 'passed its budget' : 'is still running at twice its budget after the handoff request';
  const cwd = input.cwd ? ` in ${input.cwd.split('/').slice(-2).join('/')}` : '';
  return `Session ${input.session_id}${cwd} ${what}: ${kTok(measure.contextTokens)} context, ${usd(measure.costUsd)} so far (ceiling ${kTok(config.ceiling.contextTokens)} or ${usd(config.ceiling.costUsd)}, model ${measure.model ?? 'unknown'}). It was asked to write its handoff and stop; a fresh session resumes from it (on Tim's Mac a new session may need his tap).`;
}

export function blockReason(d, alert, posted, config) {
  const issue = config.alertIssue.identifier;
  const steps = [
    `Session budget reached (${d.action === 'handoff' ? 'first request' : 'second and last request: the first was not followed'}). Finish only the change in hand, start nothing new, then:`,
    `1. Write the "## Handoff v1" section described in JovieInc/ci canon/HANDOFF.md into your Linear issue (patch in place; create an issue first if the work has none), and mirror it to HANDOFF.md in your notes folder if you have one.`,
  ];
  if (!posted) steps.push(`2. Post this one comment on ${issue} with your Linear tool, verbatim: "${alert}"`);
  steps.push(`${posted ? 2 : 3}. End your turn with one line saying the handoff is ready and a fresh session should resume from it. Do not keep working in this session.`);
  return steps.join('\n');
}

// Through the shared client (.claude/rules/external-apis.md): host-wide Linear
// budget, breaker and retries. Loaded lazily so a load failure degrades to the
// session posting the alert itself instead of breaking the hook.
export async function postLinearComment(body, config, env = process.env, fetchImpl) {
  const key = env.LINEAR_API_KEY;
  if (!key) return { posted: false, why: 'no LINEAR_API_KEY in hook env' };
  try {
    const { createLinearClient } = await import('../../packages/api-client/index.ts');
    const linear = createLinearClient({
      identity: key,
      authorization: () => key,
      ...(fetchImpl ? { fetch: fetchImpl } : {}),
      log: (event) => process.stderr.write(`${JSON.stringify(event)}\n`),
    });
    // The hook has 15s; a budget wait past 8s falls back to the session.
    let timer;
    const data = await Promise.race([
      linear.graphql(
        'mutation($input: CommentCreateInput!) { commentCreate(input: $input) { success } }',
        { input: { issueId: config.alertIssue.id, body } },
        { priority: 'repair', timeoutMs: 5000 },
      ),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(new Error('budget wait'), { name: 'TimeoutError' })), 8000);
        timer.unref?.();
      }),
    ]).finally(() => clearTimeout(timer));
    if (data?.commentCreate?.success) return { posted: true };
    return { posted: false, why: 'linear not created' };
  } catch (error) {
    return { posted: false, why: `linear ${error?.name ?? 'Error'}` };
  }
}

export function stateDir(env = process.env) {
  return env.SESSION_BUDGET_DIR || join(homedir(), '.claude', 'session-budget');
}

function readState(dir, sessionId) {
  const file = join(dir, 'sessions', `${String(sessionId).replace(/[^\w.-]/g, '_')}.json`);
  try {
    return { file, state: JSON.parse(readFileSync(file, 'utf8')) };
  } catch {
    return { file, state: {} };
  }
}

// Returns the hook's stdout object (or null for "allow, nothing to say").
export async function runHook(input, { config = loadConfig(), env = process.env, fetchImpl, now = new Date() } = {}) {
  if (!input?.transcript_path || !input?.session_id || !existsSync(input.transcript_path)) return null;
  // This stop follows a block (ours or another hook's): let it end. A crossing
  // is picked up at the next stop, so the request is never lost or looped.
  if (input.stop_hook_active) return null;
  const measure = measureTranscript(readFileSync(input.transcript_path, 'utf8'), config);
  const dir = stateDir(env);
  mkdirSync(join(dir, 'sessions'), { recursive: true });
  const { file, state } = readState(dir, input.session_id);
  const d = decide(measure, state, config);
  if (d.action === 'none') return null;

  const alert = alertText(d, measure, input, config);
  const delivery = await postLinearComment(alert, config, env, fetchImpl);
  const record = {
    at: now.toISOString(),
    session: input.session_id,
    cwd: input.cwd ?? null,
    action: d.action,
    tier: d.tier,
    contextTokens: measure.contextTokens,
    costUsd: Number(measure.costUsd.toFixed(4)),
    model: measure.model,
    unpricedModels: measure.unpricedModels,
    alertPosted: delivery.posted ? 'hook' : `session (${delivery.why})`,
  };
  appendFileSync(join(dir, 'ledger.jsonl'), `${JSON.stringify(record)}\n`);
  writeFileSync(file, JSON.stringify({ ...state, tier: d.tier, [`tier${d.tier}At`]: record.at }));

  return {
    decision: 'block',
    reason: blockReason(d, alert, delivery.posted, config),
    systemMessage: `Session budget: ${kTok(measure.contextTokens)} context, ${usd(measure.costUsd)}. Handoff requested.`,
  };
}

async function main() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  try {
    const out = await runHook(JSON.parse(raw || '{}'));
    if (out) process.stdout.write(`${JSON.stringify(out)}\n`);
  } catch (error) {
    // Never block a session on a hook bug, but say so where the user sees it.
    process.stdout.write(`${JSON.stringify({ systemMessage: `session-budget hook error: ${error.message}` })}\n`);
    try {
      const dir = stateDir();
      mkdirSync(dir, { recursive: true });
      appendFileSync(join(dir, 'ledger.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), action: 'hook-error', error: error.message })}\n`);
    } catch {}
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();

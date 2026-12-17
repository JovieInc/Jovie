#!/usr/bin/env node
// Agent Plugins 1.1 PreToolUse handler for company-wide tool-call policy.
//
// Contract (spec §7.3.3, §7.3.6): reads one PreToolUse event on stdin and
// writes nothing (no opinion) or {"decision":"deny","reason":...}. It never
// returns "allow".
//
// Only an explicit `--mode enforce` can change client behaviour. In any other
// mode (shadow, missing or invalid) every outcome, including internal errors
// and the stdin deadline, exits 0 with no output, so even a client configured
// to fail closed cannot block on this handler. In enforce mode an internal
// error exits 1 (a portable handler failure; the client picks fail-open or
// fail-closed). Errors and telemetry carry codes only, never tool content.
// This is advisory policy, not a security boundary.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const PROFILES = new Set([
  'shell',
  'file.modify',
  'file.read',
  'mcp',
  'web.fetch',
  'web.search',
]);
const MODES = new Set(['shadow', 'enforce']);
const DEFAULT_DEADLINE_MS = 2000;
const MAX_INPUT_BYTES = 1024 * 1024;

class PolicyError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

function fail(code) {
  throw new PolicyError(code);
}

function parseArgs(argv) {
  const args = { mode: 'shadow', deadlineMs: DEFAULT_DEADLINE_MS };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i];
    const value = argv[i + 1];
    if (value === undefined) fail('args-missing-value');
    if (key === '--policy') args.policy = value;
    else if (key === '--mode') args.mode = value;
    else if (key === '--log-dir') args.logDir = value;
    else if (key === '--deadline-ms') args.deadlineMs = Number(value);
    else fail('args-unknown');
  }
  if (!args.policy) fail('args-no-policy');
  if (!MODES.has(args.mode)) fail('args-invalid-mode');
  if (!Number.isInteger(args.deadlineMs) || args.deadlineMs < 1)
    fail('args-invalid-deadline');
  return args;
}

function compile(pattern, ruleId) {
  try {
    return new RegExp(pattern);
  } catch {
    fail(`policy-invalid-pattern:${ruleId}`);
  }
}

function loadPolicy(path) {
  let policy;
  try {
    policy = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    fail('policy-unreadable');
  }
  if (policy?.version !== 1 || !Array.isArray(policy.rules))
    fail('policy-invalid');
  const ids = new Set();
  return policy.rules.map(rule => {
    if (typeof rule.id !== 'string' || ids.has(rule.id))
      fail('policy-invalid-rule-id');
    ids.add(rule.id);
    if (!PROFILES.has(rule.profile)) fail('policy-invalid-profile');
    if (typeof rule.reason !== 'string' || !rule.reason)
      fail('policy-invalid-reason');
    return {
      ...rule,
      segmentAll: rule.segmentAll?.map(p => compile(p, rule.id)),
      segmentAny: rule.segmentAny?.map(p => compile(p, rule.id)),
      pathPattern: rule.pathPattern && compile(rule.pathPattern, rule.id),
      exceptPattern: rule.exceptPattern && compile(rule.exceptPattern, rule.id),
    };
  });
}

// Quoted text containing whitespace is prose (commit messages, echo text),
// not a command word, so its content is masked before matching.
function maskProse(command) {
  return command.replace(
    /(["'])((?:(?!\1)[^\\]|\\.)*?\s(?:(?!\1)[^\\]|\\.)*?)\1/g,
    '$1_$1'
  );
}

function shellSegments(command) {
  return maskProse(command)
    .split(/\|\||&&|[;&|\n]|\$\(|\(/)
    .map(s => s.trim())
    .filter(Boolean);
}

function pathMatches(rule, path) {
  const normalized = path.replaceAll('\\', '/');
  return (
    rule.pathPattern.test(normalized) && !rule.exceptPattern?.test(normalized)
  );
}

function fileModifyPaths(operation) {
  return operation.kind === 'move'
    ? [operation.from, operation.to]
    : [operation.path];
}

function evaluate(rules, profile) {
  for (const rule of rules) {
    if (rule.profile !== profile.name) continue;
    const input = profile.input;
    if (rule.profile === 'shell' && typeof input.command === 'string') {
      const hit = shellSegments(input.command).some(segment =>
        rule.segmentAll
          ? rule.segmentAll.every(re => re.test(segment))
          : rule.segmentAny.some(re => re.test(segment))
      );
      if (hit) return rule;
    }
    if (rule.profile === 'file.modify' && Array.isArray(input.operations)) {
      const hit = input.operations.some(
        op =>
          rule.kinds.includes(op?.kind) &&
          fileModifyPaths(op).some(
            p => typeof p === 'string' && pathMatches(rule, p)
          )
      );
      if (hit) return rule;
    }
    if (
      rule.profile === 'file.read' &&
      typeof input.path === 'string' &&
      pathMatches(rule, input.path)
    ) {
      return rule;
    }
  }
  return undefined;
}

function readStdin(deadlineMs) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    const timer = setTimeout(() => {
      process.stdin.destroy();
      reject(new PolicyError('stdin-deadline'));
    }, deadlineMs);
    process.stdin.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_INPUT_BYTES) {
        clearTimeout(timer);
        process.stdin.destroy();
        reject(new PolicyError('stdin-too-large'));
        return;
      }
      chunks.push(chunk);
    });
    process.stdin.on('end', () => {
      clearTimeout(timer);
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    process.stdin.on('error', () => {
      clearTimeout(timer);
      reject(new PolicyError('stdin-error'));
    });
  });
}

function parseEvent(text) {
  if (text.trim() === '') fail('stdin-empty');
  let event;
  try {
    event = JSON.parse(text);
  } catch {
    fail('stdin-not-json');
  }
  if (!event || typeof event !== 'object' || Array.isArray(event))
    fail('stdin-not-object');
  if (event.hook_event_name !== 'PreToolUse') fail('event-unsupported');
  for (const field of ['session_id', 'cwd', 'tool_use_id', 'tool_name']) {
    if (typeof event[field] !== 'string') fail(`event-invalid-${field}`);
  }
  return event;
}

function record(logDir, entry) {
  if (!logDir) return;
  try {
    if (!existsSync(logDir)) mkdirSync(logDir, { recursive: true });
    appendFileSync(
      join(logDir, 'pre-tool-use.jsonl'),
      `${JSON.stringify(entry)}\n`
    );
  } catch {
    // Audit logging must never change the decision.
  }
}

function decide(args, rules, event) {
  const profile = event.tool_profile;
  const session = createHash('sha256')
    .update(event.session_id)
    .digest('hex')
    .slice(0, 12);
  const base = { at: new Date().toISOString(), session, mode: args.mode };

  if (
    !profile ||
    typeof profile.name !== 'string' ||
    !profile.input ||
    typeof profile.input !== 'object'
  ) {
    record(args.logDir, { ...base, outcome: 'unintercepted' });
    return undefined;
  }
  if (!PROFILES.has(profile.name)) {
    record(args.logDir, {
      ...base,
      profile: 'unknown',
      outcome: 'unintercepted',
    });
    return undefined;
  }
  const rule = evaluate(rules, profile);
  if (!rule) return undefined;
  record(args.logDir, {
    ...base,
    profile: profile.name,
    rule: rule.id,
    outcome: args.mode === 'enforce' ? 'deny' : 'would-deny',
  });
  if (args.mode !== 'enforce') return undefined;
  return {
    decision: 'deny',
    reason: `${rule.reason} [jovie-agent-policy:${rule.id}]`,
  };
}

function argValue(argv, key) {
  const index = argv.indexOf(key);
  return index === -1 ? undefined : argv[index + 1];
}

async function main() {
  const argv = process.argv.slice(2);
  const enforce = argValue(argv, '--mode') === 'enforce';
  const logDir = argValue(argv, '--log-dir');
  try {
    const args = parseArgs(argv);
    const rules = loadPolicy(args.policy);
    const event = parseEvent(await readStdin(args.deadlineMs));
    const result = decide(args, rules, event);
    if (result) process.stdout.write(JSON.stringify(result));
    process.exitCode = 0;
  } catch (error) {
    const code = error instanceof PolicyError ? error.code : 'internal';
    record(logDir, {
      at: new Date().toISOString(),
      mode: enforce ? 'enforce' : 'shadow',
      outcome: 'error',
      error: code,
    });
    process.stderr.write(`jovie-agent-policy: error ${code}\n`);
    process.exitCode = enforce ? 1 : 0;
  }
  process.stdin.destroy();
}

await main();

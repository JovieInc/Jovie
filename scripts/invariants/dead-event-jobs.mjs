#!/usr/bin/env node
// @queue-drift-baseline {"baseline":"scripts/invariants/dead-event-jobs.baseline.json","semantic":"combine-safe"}
/**
 * Dead-event jobs guard (JOV-17978).
 *
 *   node scripts/invariants/dead-event-jobs.mjs check
 *   node scripts/invariants/dead-event-jobs.mjs list
 *
 * A job whose if: can only be true for an event its workflow never starts on
 * shows "skipped" on every run, which reads as fine. ci-pen-diff sat that way
 * from Nov 8 (if: github.event_name == 'pull_request' in a workflow with no
 * pull_request trigger). For every trigger the workflow declares, this
 * evaluates the job's if: with github.event_name fixed to that trigger and
 * every other value unknown. A job is dead when no trigger can make it true.
 * Reusable workflows (workflow_call) inherit the caller's event and are skipped.
 *
 * check fails on a dead job missing from dead-event-jobs.baseline.json. The
 * baseline is today's debt; entries that are no longer dead print as stale
 * so they can be dropped, without failing a merge that clears them.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load as yamlLoad } from 'js-yaml';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const WORKFLOWS_DIR = '.github/workflows';
export const BASELINE_PATH = 'scripts/invariants/dead-event-jobs.baseline.json';
export const BASELINE_SCHEMA = 'jovie.dead-event-jobs/v1';

const U = Symbol('unknown');

function tokenize(text) {
  const tokens = [];
  const re =
    /\s+|('(?:[^']|'')*')|(&&|\|\||==|!=|<=|>=|[!()<>,[\].*])|(-?\d+(?:\.\d+)?)|([A-Za-z_][\w-]*)/gy;
  let m;
  while (re.lastIndex < text.length) {
    const at = re.lastIndex;
    m = re.exec(text);
    if (!m || m.index !== at) throw new Error('cannot parse: ' + text);
    if (m[1])
      tokens.push({ t: 'str', v: m[1].slice(1, -1).replaceAll("''", "'") });
    else if (m[2]) tokens.push({ t: 'op', v: m[2] });
    else if (m[3]) tokens.push({ t: 'num', v: Number(m[3]) });
    else if (m[4]) tokens.push({ t: 'id', v: m[4] });
  }
  return tokens;
}

/** Parses a GitHub Actions expression into a small AST. */
export function parseExpression(text) {
  const tokens = tokenize(text);
  let i = 0;
  const peek = () => tokens[i];
  const eat = v => {
    const tok = tokens[i];
    if (!tok || tok.v !== v) throw new Error('expected ' + v + ' in: ' + text);
    i += 1;
  };
  const binary = (next, ops) => () => {
    let left = next();
    while (peek()?.t === 'op' && ops.includes(peek().v)) {
      const op = tokens[i++].v;
      left = { k: 'bin', op, left, right: next() };
    }
    return left;
  };
  const primary = () => {
    const tok = tokens[i++];
    if (!tok) throw new Error('unexpected end: ' + text);
    if (tok.t === 'op' && tok.v === '!') return { k: 'not', e: primary() };
    if (tok.t === 'op' && tok.v === '(') {
      const e = or();
      eat(')');
      return postfix(e);
    }
    if (tok.t === 'str' || tok.t === 'num')
      return postfix({ k: 'lit', v: tok.v });
    if (tok.t === 'id') {
      if (tok.v === 'true' || tok.v === 'false')
        return { k: 'lit', v: tok.v === 'true' };
      if (tok.v === 'null') return { k: 'lit', v: null };
      if (peek()?.v === '(') {
        i += 1;
        const args = [];
        while (peek()?.v !== ')') {
          args.push(or());
          if (peek()?.v === ',') i += 1;
        }
        eat(')');
        return postfix({ k: 'call', name: String(tok.v).toLowerCase(), args });
      }
      return postfix({ k: 'ref', path: [tok.v] });
    }
    throw new Error('unexpected ' + tok.v + ' in: ' + text);
  };
  const postfix = node => {
    let n = node;
    for (;;) {
      if (peek()?.v === '.') {
        i += 1;
        const tok = tokens[i++];
        n =
          n.k === 'ref'
            ? { k: 'ref', path: [...n.path, tok.v] }
            : { k: 'opaque' };
      } else if (peek()?.v === '[') {
        i += 1;
        or();
        eat(']');
        n = { k: 'opaque' };
      } else return n;
    }
  };
  const cmp = binary(primary, ['==', '!=', '<', '>', '<=', '>=']);
  const and = binary(cmp, ['&&']);
  const or = binary(and, ['||']);
  const ast = or();
  if (i !== tokens.length) throw new Error('trailing tokens in: ' + text);
  return ast;
}

const truthy = v => (v === U ? U : Boolean(v) && v !== 0 && v !== '');
const norm = v => (typeof v === 'string' ? v.toLowerCase() : v);

/** Three-valued evaluation: values are known literals or U (unknown). */
export function evaluate(node, env) {
  switch (node.k) {
    case 'lit':
      return node.v;
    case 'opaque':
      return U;
    case 'ref': {
      const key = node.path.join('.').toLowerCase();
      return key in env ? env[key] : U;
    }
    case 'not': {
      const v = truthy(evaluate(node.e, env));
      return v === U ? U : !v;
    }
    case 'call': {
      const args = node.args.map(a => evaluate(a, env));
      if (node.name === 'fromjson' && typeof args[0] === 'string') {
        try {
          return JSON.parse(args[0]);
        } catch {
          return U;
        }
      }
      if (node.name === 'contains' && args.every(a => a !== U)) {
        const [hay, needle] = args;
        if (Array.isArray(hay)) return hay.map(norm).includes(norm(needle));
        if (typeof hay === 'string')
          return norm(hay).includes(String(norm(needle)));
      }
      return U;
    }
    case 'bin': {
      if (node.op === '&&') {
        const l = evaluate(node.left, env);
        if (truthy(l) === false) return l;
        const r = evaluate(node.right, env);
        if (truthy(r) === false) return r;
        return l === U || r === U ? U : r;
      }
      if (node.op === '||') {
        const l = evaluate(node.left, env);
        if (truthy(l) === true) return l;
        const r = evaluate(node.right, env);
        if (truthy(r) === true) return r;
        return l === U || r === U ? U : r;
      }
      const l = evaluate(node.left, env);
      const r = evaluate(node.right, env);
      if (l === U || r === U) return U;
      if (node.op === '==') return norm(l) === norm(r);
      if (node.op === '!=') return norm(l) !== norm(r);
      return U;
    }
    default:
      return U;
  }
}

export function triggersOf(on) {
  if (on == null) return [];
  if (typeof on === 'string') return [on];
  if (Array.isArray(on)) return on.map(String);
  return Object.keys(on);
}

function stripWrapper(condition) {
  const text = String(condition).trim();
  const m = /^\$\{\{([\s\S]*)\}\}$/u.exec(text);
  return m && !m[1].includes('}}') ? m[1].trim() : text;
}

/** True when no trigger of the workflow can make the job's if: true. */
export function isDeadCondition(condition, triggers) {
  if (condition == null || typeof condition === 'boolean')
    return condition === false;
  const ast = parseExpression(stripWrapper(condition));
  if (triggers.length === 0) return false;
  return triggers.every(
    event => truthy(evaluate(ast, { 'github.event_name': event })) === false
  );
}

const STATUS_OVERRIDE = /\b(?:always|failure|cancelled)\s*\(/u;

/**
 * Lists workflow#job ids that can never run: the job's own if: is false for
 * every declared trigger, or it needs a dead job and has no always(),
 * failure() or cancelled() to run past a skipped dependency.
 */
export function findDeadJobs(workflows) {
  const dead = [];
  for (const { file, doc } of workflows) {
    const triggers = triggersOf(doc?.on ?? doc?.true);
    if (triggers.includes('workflow_call')) continue;
    const jobs = Object.entries(doc?.jobs ?? {}).filter(([, job]) => job);
    const deadIds = new Set(
      jobs
        .filter(([, job]) => 'if' in job && isDeadCondition(job.if, triggers))
        .map(([id]) => id)
    );
    for (let grew = true; grew; ) {
      grew = false;
      for (const [id, job] of jobs) {
        if (deadIds.has(id) || STATUS_OVERRIDE.test(String(job.if ?? '')))
          continue;
        const needs = [job.needs ?? []].flat();
        if (needs.some(need => deadIds.has(need))) {
          deadIds.add(id);
          grew = true;
        }
      }
    }
    for (const id of deadIds) dead.push(file + '#' + id);
  }
  return dead.sort();
}

export function loadWorkflows(root = REPO_ROOT) {
  const dir = join(root, WORKFLOWS_DIR);
  return readdirSync(dir)
    .filter(f => /\.ya?ml$/u.test(f))
    .sort()
    .map(file => ({
      file,
      doc: yamlLoad(readFileSync(join(dir, file), 'utf8')),
    }));
}

export function checkDeadJobs(dead, baseline) {
  const known = new Set(Object.keys(baseline?.jobs ?? {}));
  const deadSet = new Set(dead);
  return {
    added: dead.filter(id => !known.has(id)),
    stale: [...known].filter(id => !deadSet.has(id)).sort(),
  };
}

export function main(
  argv = process.argv.slice(2),
  { root = REPO_ROOT, out = console.log, err = console.error } = {}
) {
  const [cmd] = argv;
  const dead = findDeadJobs(loadWorkflows(root));
  if (cmd === 'list') {
    for (const id of dead) out(id);
    return 0;
  }
  if (cmd !== 'check') {
    err('usage: dead-event-jobs.mjs check | list');
    return 2;
  }
  const baseline = JSON.parse(readFileSync(join(root, BASELINE_PATH), 'utf8'));
  if (baseline.schema !== BASELINE_SCHEMA) {
    err(
      '[dead-event-jobs] x ' +
        BASELINE_PATH +
        ' schema must be ' +
        BASELINE_SCHEMA
    );
    return 1;
  }
  const { added, stale } = checkDeadJobs(dead, baseline);
  for (const id of added)
    err(
      '[dead-event-jobs] x ' +
        id +
        ': its if: can only pass on an event this workflow never starts on, so it is skipped on every run. Add the trigger, move the job to a workflow that starts on that event, or fix the condition.'
    );
  for (const id of stale)
    out(
      '[dead-event-jobs] stale baseline entry ' +
        id +
        ' (no longer dead; drop it from ' +
        BASELINE_PATH +
        ')'
    );
  out(
    '[dead-event-jobs] ' +
      dead.length +
      ' dead job(s); baseline holds ' +
      Object.keys(baseline.jobs ?? {}).length +
      '; ' +
      added.length +
      ' new'
  );
  return added.length ? 1 : 0;
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
)
  process.exitCode = main();

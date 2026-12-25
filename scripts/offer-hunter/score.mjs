#!/usr/bin/env node
/**
 * Offer hunter scorer (JOV-17688, Strategy captain).
 *
 * Ranks candidate businesses whose verified revenue comes from one offer,
 * names the next work step for each, gates experiments on their metric and
 * evaluates the method itself. Pure and deterministic: the same files and
 * as-of date always give the same output. Data lives in the private Ops repo
 * (canon/strategy/offer-hunter/); this public file holds only the method.
 *
 * Guards fail the run (exit 1):
 *   - every revenue figure, price and complaint has a source URL and a date;
 *   - every cost row is dated and included usage, or carries Tim's approval;
 *   - no experiment sends outbound without Tim's approval (drafts only).
 *
 * Usage: node scripts/offer-hunter/score.mjs <dir> [--as-of YYYY-MM-DD] [--json]
 *   <dir> holds candidates.jsonl and optional experiments.jsonl, costs.jsonl.
 * Exit 0 when the guards pass, 1 when any fails, 2 on usage errors.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const STALE_DAYS = 60;
export const MIN_QUEUE = 3;
export const DEFAULT_GATE = Object.freeze({
  metric: 'paid_starts',
  threshold: 3,
  per: 100,
});
export const WEIGHTS = Object.freeze({
  revenue: 0.35,
  fit: 0.3,
  pain: 0.2,
  unserved: 0.15,
});

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const URL_RE = /^https?:\/\/\S+$/;
const DAY_MS = 86_400_000;
const PERIOD_TO_MONTHS = { month: 1, '30d': 1, year: 12 };
const STATUSES = new Set(['proposed', 'running', 'ended', 'killed']);

function isDate(value) {
  return (
    typeof value === 'string' &&
    DATE.test(value) &&
    !Number.isNaN(Date.parse(value + 'T00:00:00Z'))
  );
}

function daysBetween(from, to) {
  return Math.floor(
    (Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / DAY_MS
  );
}

function sourceErrors(where, source) {
  if (!source || typeof source !== 'object')
    return [where + ': missing source'];
  const errors = [];
  if (typeof source.url !== 'string' || !URL_RE.test(source.url))
    errors.push(where + ': source.url must be an http(s) URL');
  if (!isDate(source.date))
    errors.push(where + ': source.date must be YYYY-MM-DD');
  return errors;
}

/** Parse JSON lines; blank lines and lines starting with # are skipped. */
export function parseJsonl(text, label = 'jsonl') {
  const rows = [];
  const errors = [];
  text.split(/\r?\n/).forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    try {
      rows.push(JSON.parse(trimmed));
    } catch {
      errors.push(label + ':' + (index + 1) + ': invalid JSON');
    }
  });
  return { rows, errors };
}

/** Monthly revenue in the figure's currency, or null when unusable. */
export function monthlyRevenue(revenue) {
  if (!revenue || typeof revenue.amount !== 'number') return null;
  const months = PERIOD_TO_MONTHS[revenue.period];
  if (!months || revenue.amount < 0) return null;
  return revenue.amount / months;
}

/** Guard errors for one candidate: every figure and complaint sourced and dated. */
export function validateCandidate(candidate, asOf) {
  const id = candidate?.id;
  const where = 'candidate ' + (id ?? '<no id>');
  const errors = [];
  if (typeof id !== 'string' || !id) errors.push(where + ': missing id');
  if (typeof candidate?.name !== 'string' || !candidate.name)
    errors.push(where + ': missing name');
  if (typeof candidate?.offer !== 'string' || !candidate.offer)
    errors.push(where + ': missing offer');
  if (candidate?.revenue != null) {
    if (monthlyRevenue(candidate.revenue) === null)
      errors.push(where + ': revenue needs amount and period (month|30d|year)');
    errors.push(...sourceErrors(where + ' revenue', candidate.revenue.source));
  }
  if (candidate?.price != null) {
    if (typeof candidate.price.min !== 'number')
      errors.push(where + ': price.min must be a number');
    errors.push(...sourceErrors(where + ' price', candidate.price.source));
  }
  const fit = candidate?.fit;
  if (
    !fit ||
    !Number.isInteger(fit.score) ||
    fit.score < 0 ||
    fit.score > 3 ||
    typeof fit.reason !== 'string' ||
    !fit.reason
  )
    errors.push(where + ': fit needs an integer score 0-3 and a reason');
  for (const [key, label] of [
    ['complaints', 'complaint'],
    ['unserved', 'unserved segment'],
  ]) {
    const list = candidate?.[key] ?? [];
    if (!Array.isArray(list)) {
      errors.push(where + ': ' + key + ' must be an array');
      continue;
    }
    list.forEach((item, index) => {
      const at = where + ' ' + label + ' ' + (index + 1);
      if (typeof item?.text !== 'string' || !item.text)
        errors.push(at + ': missing text');
      errors.push(...sourceErrors(at, item));
    });
  }
  if (asOf) {
    const dates = [
      candidate?.revenue?.source?.date,
      candidate?.price?.source?.date,
      ...(candidate?.complaints ?? []).map(c => c?.date),
      ...(candidate?.unserved ?? []).map(u => u?.date),
    ].filter(isDate);
    for (const date of dates)
      if (daysBetween(date, asOf) < 0)
        errors.push(
          where + ': source date ' + date + ' is after as-of ' + asOf
        );
  }
  return errors;
}

/** Guard errors for one experiment row. */
export function validateExperiment(experiment, candidateIds) {
  const where = 'experiment ' + (experiment?.id ?? '<no id>');
  const errors = [];
  if (typeof experiment?.id !== 'string' || !experiment.id)
    errors.push(where + ': missing id');
  if (!candidateIds.has(experiment?.candidate))
    errors.push(where + ': unknown candidate ' + experiment?.candidate);
  if (!STATUSES.has(experiment?.status))
    errors.push(where + ': status must be proposed|running|ended|killed');
  if (!isDate(experiment?.proposed))
    errors.push(where + ': proposed must be YYYY-MM-DD');
  if (typeof experiment?.scoreAtProposal !== 'number')
    errors.push(where + ': scoreAtProposal must be a number');
  const outreach = experiment?.outreach;
  if (outreach && outreach.mode !== 'draft' && !outreach.approval)
    errors.push(
      where +
        ": outbound needs Tim's approval (outreach.approval); drafts go to the Ovie inbox"
    );
  if (experiment?.status === 'ended') {
    const result = experiment.result;
    if (
      !result ||
      !Number.isInteger(result.qualifiedVisitors) ||
      !Number.isInteger(result.paidStarts) ||
      !isDate(result.endedAt)
    )
      errors.push(
        where +
          ': ended needs result.qualifiedVisitors, result.paidStarts and result.endedAt'
      );
  }
  return errors;
}

/** Guard errors for one cost row: dated, sourced, included usage or approved. */
export function validateCost(cost, index) {
  const where = 'cost ' + (index + 1);
  const errors = [];
  if (!isDate(cost?.date)) errors.push(where + ': date must be YYYY-MM-DD');
  if (typeof cost?.source !== 'string' || !cost.source)
    errors.push(where + ': missing source (tool or provider)');
  if (typeof cost?.usd !== 'number' || cost.usd < 0)
    errors.push(where + ': usd must be a non-negative number');
  if (cost?.billing !== 'included' && !cost?.approval)
    errors.push(
      where +
        ': billing ' +
        cost?.billing +
        " is outside included usage without Tim's approval"
    );
  return errors;
}

/** Revenue status: verified and fresh, stale, or missing. */
export function revenueStatus(candidate, asOf) {
  const revenue = candidate.revenue;
  if (!revenue || revenue.verified !== true || monthlyRevenue(revenue) === null)
    return 'missing';
  if (asOf && daysBetween(revenue.source.date, asOf) > STALE_DAYS)
    return 'stale';
  return 'fresh';
}

/** Deterministic 0-100 score. Revenue counts only when verified and fresh. */
export function scoreCandidate(candidate, asOf) {
  const status = revenueStatus(candidate, asOf);
  const mrr = status === 'fresh' ? monthlyRevenue(candidate.revenue) : 0;
  const parts = {
    revenue: mrr > 1 ? Math.min(1, Math.log10(mrr) / 6) : 0,
    fit: candidate.fit.score / 3,
    pain: Math.min((candidate.complaints ?? []).length, 5) / 5,
    unserved: Math.min((candidate.unserved ?? []).length, 3) / 3,
  };
  const total = Object.entries(WEIGHTS).reduce(
    (sum, [key, weight]) => sum + weight * parts[key],
    0
  );
  return { score: Math.round(total * 1000) / 10, parts, revenue: status };
}

/** Gate verdict for an experiment: pass, fail, insufficient, or open. */
export function gateVerdict(experiment) {
  if (experiment.status === 'killed') return 'fail';
  if (experiment.status !== 'ended') return 'open';
  const gate = { ...DEFAULT_GATE, ...(experiment.gate ?? {}) };
  const { qualifiedVisitors, paidStarts } = experiment.result;
  if (qualifiedVisitors < gate.per) return 'insufficient';
  return (paidStarts / qualifiedVisitors) * gate.per >= gate.threshold
    ? 'pass'
    : 'fail';
}

/** The candidate's next work item. */
export function nextStep(candidate, revenue, experiments) {
  const own = experiments.filter(e => e.candidate === candidate.id);
  const live = own.find(e => e.status === 'running');
  if (live) return 'measure:' + live.id;
  const queued = own.find(e => e.status === 'proposed');
  if (queued) return 'build:' + queued.id;
  const verdicts = own.map(gateVerdict);
  if (verdicts.includes('pass')) return 'double-down';
  const short = own.find(e => gateVerdict(e) === 'insufficient');
  if (short) return 'extend:' + short.id;
  if (verdicts.length > 0) return 'killed';
  if (revenue === 'missing') return 'verify-revenue';
  if (revenue === 'stale') return 'refresh-verification';
  if ((candidate.unserved ?? []).length === 0) return 'find-unserved';
  return 'propose';
}

/**
 * Rank accuracy: probability that a passed experiment was scored higher at
 * proposal than a failed one (pairwise concordance, ties count half).
 * Null until at least one pass and one fail exist.
 */
export function rankAccuracy(experiments) {
  const decided = experiments
    .map(e => ({ score: e.scoreAtProposal, verdict: gateVerdict(e) }))
    .filter(e => e.verdict === 'pass' || e.verdict === 'fail');
  const passes = decided.filter(e => e.verdict === 'pass');
  const fails = decided.filter(e => e.verdict === 'fail');
  if (!passes.length || !fails.length) return null;
  let concordant = 0;
  for (const p of passes)
    for (const f of fails)
      concordant += p.score > f.score ? 1 : p.score === f.score ? 0.5 : 0;
  return (
    Math.round((concordant / (passes.length * fails.length)) * 1000) / 1000
  );
}

/** Method eval: rank accuracy, cost per surfaced experiment, passes per month. */
export function evaluate({ experiments = [], costs = [] }) {
  const totalUsd =
    Math.round(costs.reduce((sum, c) => sum + (c.usd ?? 0), 0) * 100) / 100;
  const passedByMonth = {};
  for (const e of experiments)
    if (gateVerdict(e) === 'pass') {
      const month = e.result.endedAt.slice(0, 7);
      passedByMonth[month] = (passedByMonth[month] ?? 0) + 1;
    }
  const proposedQueue = experiments.filter(e => e.status === 'proposed').length;
  return {
    experiments: experiments.length,
    passedByMonth,
    rankAccuracy: rankAccuracy(experiments),
    totalUsd,
    costPerExperiment: experiments.length
      ? Math.round((totalUsd / experiments.length) * 100) / 100
      : null,
    proposedQueue,
    needsSourcing: proposedQueue < MIN_QUEUE,
  };
}

/** Full run: guards, ranked candidates with next steps, and the method eval. */
export function run({ candidates = [], experiments = [], costs = [], asOf }) {
  const errors = [];
  if (!isDate(asOf)) errors.push('as-of must be YYYY-MM-DD');
  const ids = new Set();
  for (const candidate of candidates) {
    errors.push(...validateCandidate(candidate, isDate(asOf) ? asOf : null));
    if (ids.has(candidate?.id))
      errors.push('candidate ' + candidate.id + ': duplicate id');
    ids.add(candidate?.id);
  }
  const expIds = new Set();
  for (const experiment of experiments) {
    errors.push(...validateExperiment(experiment, ids));
    if (expIds.has(experiment?.id))
      errors.push('experiment ' + experiment.id + ': duplicate id');
    expIds.add(experiment?.id);
  }
  costs.forEach((cost, index) => errors.push(...validateCost(cost, index)));
  if (errors.length) return { ok: false, errors, ranked: [], evaluation: null };
  const ranked = candidates
    .map(candidate => {
      const scored = scoreCandidate(candidate, asOf);
      return {
        id: candidate.id,
        name: candidate.name,
        ...scored,
        next: nextStep(candidate, scored.revenue, experiments),
      };
    })
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return {
    ok: true,
    errors,
    ranked,
    evaluation: evaluate({ experiments, costs }),
  };
}

function readRows(dir, name, required, errors) {
  const path = join(dir, name);
  if (!existsSync(path)) {
    if (required) errors.push(name + ': not found in ' + dir);
    return [];
  }
  const parsed = parseJsonl(readFileSync(path, 'utf8'), name);
  errors.push(...parsed.errors);
  return parsed.rows;
}

function render(result) {
  if (!result.ok)
    return (
      'offer-hunter: FAIL\n' +
      result.errors.map(e => '- ' + e).join('\n') +
      '\n'
    );
  const lines = ['offer-hunter: ok', ''];
  for (const r of result.ranked)
    lines.push(
      r.score.toFixed(1).padStart(5) +
        '  ' +
        r.id.padEnd(16) +
        ' revenue=' +
        r.revenue.padEnd(7) +
        ' next=' +
        r.next
    );
  const e = result.evaluation;
  lines.push(
    '',
    'experiments=' +
      e.experiments +
      ' rankAccuracy=' +
      (e.rankAccuracy ?? 'n/a') +
      ' costPerExperiment=' +
      (e.costPerExperiment ?? 'n/a') +
      ' totalUsd=' +
      e.totalUsd,
    'passedByMonth=' +
      JSON.stringify(e.passedByMonth) +
      ' proposedQueue=' +
      e.proposedQueue +
      (e.needsSourcing ? ' needs-sourcing' : '')
  );
  return lines.join('\n') + '\n';
}

export function main(argv = process.argv.slice(2)) {
  const json = argv.includes('--json');
  const asOfIndex = argv.indexOf('--as-of');
  const asOf =
    asOfIndex >= 0
      ? argv[asOfIndex + 1]
      : new Date().toISOString().slice(0, 10);
  const dir = argv.find(
    (arg, index) => !arg.startsWith('--') && index !== asOfIndex + 1
  );
  if (!dir || (asOfIndex >= 0 && !asOf)) {
    process.stderr.write(
      'usage: node scripts/offer-hunter/score.mjs <dir> [--as-of YYYY-MM-DD] [--json]\n'
    );
    return 2;
  }
  const readErrors = [];
  const candidates = readRows(dir, 'candidates.jsonl', true, readErrors);
  const experiments = readRows(dir, 'experiments.jsonl', false, readErrors);
  const costs = readRows(dir, 'costs.jsonl', false, readErrors);
  const result = readErrors.length
    ? { ok: false, errors: readErrors, ranked: [], evaluation: null }
    : run({ candidates, experiments, costs, asOf });
  process.stdout.write(
    json ? JSON.stringify(result, null, 2) + '\n' : render(result)
  );
  return result.ok ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main();

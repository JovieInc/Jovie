#!/usr/bin/env node
/**
 * Deliberate tech debt disclosure for shared-code suppressions (JOV-17157).
 *
 * When a pull request adds a type-safety escape in a high-bar path, it must
 * declare payoff intent: tech-debt label, Linear id, and payoff date lines in
 * the PR body (or an update to docs/TECH_DEBT_TRACKER.md in the same diff).
 *
 *   node scripts/deliberate-tech-debt-gate.mjs --check
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const SCHEMA = 'jovie.deliberate-tech-debt-gate/v1';
export const TECH_DEBT_LABEL = 'tech-debt';
export const LINEAR_RE = /^[ \t]*tech-debt-linear:[ \t]*(JOV-\d+)\s*$/im;
export const PAYOFF_RE =
  /^[ \t]*tech-debt-payoff:[ \t]*(\d{4}-\d{2}-\d{2})\s*$/im;

const SHARED_PATH =
  /^(?:apps\/web\/lib\/|scripts\/|packages\/|apps\/web\/components\/ui\/)/u;

const TS_EXPECT = ['@ts-', 'expect-error'].join('');
const TS_NOCHECK = ['@ts-', 'nocheck'].join('');
const ESLINT_OFF = ['eslint', '-disable'].join('');
const BIOME_OFF = ['biome', '-ignore'].join('');
const ADDED_ESCAPE = new RegExp(
  [
    String.raw`^\+.*${TS_EXPECT}\b`,
    String.raw`^\+.*${TS_NOCHECK}\b`,
    String.raw`^\+.*\/\/\s*${ESLINT_OFF}(?:-next-line)?\b`,
    String.raw`^\+.*\/\/\s*${BIOME_OFF}\b`,
    String.raw`^\+.*\/\*\s*${ESLINT_OFF}`,
  ].join('|'),
  'm'
);

const TEST_FILE = /\.test\.(?:mjs|cjs|js|ts|tsx)$/u;

export function isSharedTechDebtPath(path) {
  if (TEST_FILE.test(path)) return false;
  return SHARED_PATH.test(path);
}

export function addedEscapesInPatch(patch) {
  if (!patch) return false;
  return patch.split('\n').some(line => ADDED_ESCAPE.test(line));
}

export function readTechDebtLinear(body) {
  const match = body?.match(LINEAR_RE);
  return match ? match[1] : null;
}

export function readTechDebtPayoff(body) {
  const match = body?.match(PAYOFF_RE);
  return match ? match[1] : null;
}

export function trackerUpdatedInDiff(changed) {
  return (changed ?? []).some(
    file =>
      file === 'docs/TECH_DEBT_TRACKER.md' &&
      // Any change to the tracker satisfies the tracked-file path when escapes are deliberate.
      true
  );
}

export function disclosureComplete({ labels, body, changed }) {
  const hasLabel = (labels ?? []).includes(TECH_DEBT_LABEL);
  const linear = readTechDebtLinear(body ?? '');
  const payoff = readTechDebtPayoff(body ?? '');
  const bodyComplete =
    Boolean(linear) &&
    Boolean(payoff) &&
    /^\d{4}-\d{2}-\d{2}$/.test(payoff ?? '');
  return hasLabel && (bodyComplete || trackerUpdatedInDiff(changed));
}

function git(repoRoot, args) {
  const result = execFileSync('git', args, {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return result.trimEnd();
}

export function changedFilesSince(repoRoot, baseRef) {
  const output = git(repoRoot, [
    'diff',
    '--name-only',
    '--diff-filter=ACDMRT',
    `${baseRef}...HEAD`,
  ]);
  return output
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
}

export function diffRequiresDisclosure(
  repoRoot,
  baseRef,
  loadPatch = path => git(repoRoot, ['diff', `${baseRef}...HEAD`, '--', path])
) {
  const changed = changedFilesSince(repoRoot, baseRef);
  const offending = [];
  for (const file of changed) {
    if (!isSharedTechDebtPath(file)) continue;
    const patch = loadPatch(file);
    if (addedEscapesInPatch(patch)) offending.push(file);
  }
  return { changed, offending };
}

export function checkDeliberateTechDebt(options = {}) {
  const eventName = options.eventName ?? process.env.GITHUB_EVENT_NAME ?? '';
  if (eventName && eventName !== 'pull_request') {
    return {
      code: 0,
      reason: `deliberate-tech-debt-gate: ${eventName} is not pull_request; skipped`,
    };
  }

  const repoRoot = options.repoRoot ?? process.cwd();
  const baseRef =
    options.baseRef ?? `origin/${process.env.GITHUB_BASE_REF ?? 'main'}`;
  const body = options.body ?? '';
  const labels = options.labels ?? [];

  const { changed, offending } = options.offending
    ? { changed: options.changed ?? [], offending: options.offending }
    : diffRequiresDisclosure(repoRoot, baseRef, options.loadPatch);

  if (offending.length === 0) {
    return {
      code: 0,
      reason: 'deliberate-tech-debt-gate: no new shared-path suppressions',
    };
  }

  if (disclosureComplete({ labels, body, changed })) {
    return {
      code: 0,
      reason: `deliberate-tech-debt-gate: disclosure ok for ${offending.length} file(s)`,
    };
  }

  const missing = [];
  if (!labels.includes(TECH_DEBT_LABEL))
    missing.push(`label ${TECH_DEBT_LABEL}`);
  if (!readTechDebtLinear(body))
    missing.push('body line tech-debt-linear: JOV-####');
  if (!readTechDebtPayoff(body))
    missing.push('body line tech-debt-payoff: YYYY-MM-DD');

  return {
    code: 1,
    reason: [
      'deliberate-tech-debt-gate: shared-code suppression requires deliberate debt disclosure',
      `files: ${offending.join(', ')}`,
      `missing: ${missing.join(', ')}`,
      'Add tech-debt label, tech-debt-linear, and tech-debt-payoff to the PR body (see .claude/rules/engineering-standard.md).',
    ].join('\n'),
  };
}

function readEvent() {
  const path = process.env.GITHUB_EVENT_PATH;
  if (!path || !existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return {};
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const event = readEvent();
  const pull = event.pull_request ?? {};
  const labels = (pull.labels ?? []).map(label => label.name ?? label);
  const baseBranch = process.env.GITHUB_BASE_REF ?? pull.base?.ref ?? 'main';
  const result = checkDeliberateTechDebt({
    repoRoot: process.cwd(),
    eventName: process.env.GITHUB_EVENT_NAME,
    body: pull.body ?? process.env.PR_BODY ?? '',
    labels,
    baseRef: `origin/${baseBranch}`,
  });
  process.stdout.write(`${result.reason}\n`);
  process.exitCode = result.code;
}

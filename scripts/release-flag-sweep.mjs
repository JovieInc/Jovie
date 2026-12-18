#!/usr/bin/env node
/**
 * Stale release-flag sweep (JOV-17470). Policy: scripts/lib/release-flags.mjs
 * (what is stale or expired) and scripts/lib/release-flag-removal.mjs (the
 * codemod). Fired daily by the Gem lanes clock through
 * .github/workflows/release-flag-sweep.yml.
 *
 * For each release flag that served one value to everyone for staleAfterDays,
 * or passed its expiry with a green gate, it opens one removal PR (declaration,
 * ledger entry, call sites and dead branches). An expired flag with a red gate,
 * or a removal the codemod cannot prove, becomes one repair job instead.
 *
 *   node scripts/release-flag-sweep.mjs --report <path> [--apply] [--now <ISO date>]
 *
 * Without --apply it plans and writes the report only. Env: GH_REPO, GH_TOKEN.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  inlineCodeFlag,
  removeCodeFlagDeclaration,
  removeLedgerEntry,
} from './lib/release-flag-removal.mjs';
import {
  CODE_FLAGS_PATH,
  LEDGER_PATH,
  planSweep,
  resolveExpired,
} from './lib/release-flags.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const SEARCH_ROOTS = ['apps', 'packages'];
const SOURCE = /\.(?:[cm]?[jt]sx?)$/u;

const run = (command, args, options = {}) =>
  execFileSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    ...options,
  });

function argValue(flag) {
  const index = process.argv.indexOf(flag);
  return index === -1 ? undefined : process.argv[index + 1];
}

export function branchFor(name) {
  return `release-flag-removal/${name.toLowerCase().replaceAll('_', '-')}`;
}

function gateConclusion(workflow) {
  try {
    const out = run('gh', [
      'api',
      `repos/${process.env.GH_REPO}/actions/workflows/${workflow}/runs?branch=main&status=completed&per_page=1`,
      '--jq',
      '.workflow_runs[0].conclusion // ""',
    ]).trim();
    return out || null;
  } catch {
    return null;
  }
}

function openRemovalPr(name) {
  const out = run('gh', [
    'pr',
    'list',
    '--head',
    branchFor(name),
    '--state',
    'open',
    '--json',
    'url',
    '--jq',
    '.[0].url // ""',
  ]).trim();
  return out || null;
}

function filesMentioning(name) {
  let out = '';
  try {
    out = run('git', ['grep', '-l', '-w', '-e', name, '--', ...SEARCH_ROOTS]);
  } catch {
    return [];
  }
  return out
    .split('\n')
    .filter(path => path && path !== CODE_FLAGS_PATH && SOURCE.test(path));
}

/**
 * Apply the removal to the working tree.
 * @returns {{ files: string[], leftovers: string[] }}
 */
export function applyRemoval(name, value, { read, write, mentions }) {
  const leftovers = [];
  const files = [];
  const declaration = removeCodeFlagDeclaration(read(CODE_FLAGS_PATH), name);
  if (declaration === null) {
    return { files, leftovers: [`${CODE_FLAGS_PATH}: ${name} not found`] };
  }
  write(CODE_FLAGS_PATH, declaration);
  files.push(CODE_FLAGS_PATH);
  for (const path of mentions(name)) {
    const result = inlineCodeFlag(read(path), path, name, value);
    for (const leftover of result.leftovers)
      leftovers.push(`${path} ${leftover}`);
    if (result.changed) {
      write(path, result.text);
      files.push(path);
    }
  }
  const ledger = JSON.parse(read(LEDGER_PATH));
  write(
    LEDGER_PATH,
    `${JSON.stringify(removeLedgerEntry(ledger, name), null, 2)}\n`
  );
  files.push(LEDGER_PATH);
  return { files, leftovers };
}

export function removalBody(item, files) {
  return [
    '## What',
    '',
    `Removes release flag \`${item.name}\` and the code it no longer guards: ${item.reason}. The flag now serves \`${item.value}\` everywhere, so every \`isCodeFlagEnabled('${item.name}')\` call is inlined and the branches that became constant are folded. The declaration in \`${CODE_FLAGS_PATH}\` and its \`${LEDGER_PATH}\` entry are deleted (canon/RELEASE_LOOP.md, Flags rule 7).`,
    '',
    'Opened by the stale release-flag sweep (`scripts/release-flag-sweep.mjs`). It merges on green; a red check gets the normal repair path.',
    '',
    `Refs ${item.issue}`,
    'Refs JOV-17470',
    '',
    '<!-- customer-changelog/v1 {"releaseWorthy":false} -->',
    '',
    '## Blast radius',
    '',
    `- What could break: behaviour behind \`${item.name}\` in ${files.length} file(s): ${files.map(file => `\`${file}\``).join(', ')}.`,
    `- Proof: while the flag was live, CI ran its tests with \`FEATURE_${item.name}\` on and off; this PR's CI runs them on the inlined value.`,
    '',
    '## Guardrail',
    '',
    '- Class: stale release flags and dead code',
    '- Existing: release-flags source guard and scripts/release-flag-sweep.mjs',
    '- Status: NOW',
    '',
    '## Win',
    '',
    'n/a',
    '',
    '<!-- jovie-auto-ready: on-green -->',
    '',
  ].join('\n');
}

function publish(item, files) {
  const branch = branchFor(item.name);
  run('git', ['switch', '-C', branch]);
  run('pnpm', ['exec', 'biome', 'format', '--write', ...files]);
  run('git', ['add', '--', ...files]);
  run('git', [
    'commit',
    '-m',
    `chore(flags): remove stale release flag ${item.name} (${item.issue})`,
  ]);
  run('git', [
    'push',
    '--force-with-lease',
    'origin',
    `HEAD:refs/heads/${branch}`,
  ]);
  const bodyPath = join(
    process.env.RUNNER_TEMP ?? '/tmp',
    `${branch.replaceAll('/', '-')}.md`
  );
  writeFileSync(bodyPath, removalBody(item, files));
  return run('gh', [
    'pr',
    'create',
    '--base',
    'main',
    '--head',
    branch,
    '--title',
    `chore(flags): remove stale release flag ${item.name}`,
    '--body-file',
    bodyPath,
  ]).trim();
}

function resetToMain() {
  run('git', ['checkout', '--force', 'origin/main']);
  run('git', ['clean', '-fdq', '--', ...SEARCH_ROOTS, 'canon']);
}

export function legacyPaydown(ledger) {
  const names = (ledger.legacy ?? []).map(entry => entry.name);
  if (names.length === 0) return null;
  return {
    fingerprint: 'release-flag-legacy-paydown',
    detail: `${names.length} flags predate the release-flag doctrine (canon/RELEASE_LOOP.md, Flags). Move each into flags[] of ${LEDGER_PATH} as a release flag with owner, hold class and expiry, a kill switch, or internal tooling, or remove it; the legacy list only shrinks. Remaining: ${names.join(', ')}.`,
  };
}

function main() {
  const reportPath = argValue('--report');
  const apply = process.argv.includes('--apply');
  const nowArg = argValue('--now');
  const nowMs = nowArg ? Date.parse(`${nowArg}T00:00:00Z`) : Date.now();
  const ledger = JSON.parse(readFileSync(join(root, LEDGER_PATH), 'utf8'));
  const report = {
    schema: 'jovie-release-flag-sweep/v1',
    apply,
    removed: [],
    skipped: [],
    repairs: [],
    paydown: legacyPaydown(ledger),
  };

  for (const planned of planSweep(ledger, nowMs)) {
    const item =
      planned.action === 'expired'
        ? resolveExpired(planned, gateConclusion(planned.gateWorkflow))
        : planned;
    if (item.action === 'repair') {
      report.repairs.push({
        fingerprint: `release-flag-${item.name}`,
        detail: `Release flag ${item.name} (owner ${item.owner}, ${item.issue}) ${item.reason}. Fix the surface until the gate is green or remove the flag; it never sits silently (canon/RELEASE_LOOP.md, Flags rule 3).`,
      });
      continue;
    }
    if (!apply) {
      report.skipped.push({
        name: item.name,
        reason: `dry-run: would remove (${item.reason})`,
      });
      continue;
    }
    const existing = openRemovalPr(item.name);
    if (existing) {
      report.skipped.push({
        name: item.name,
        reason: `removal PR already open: ${existing}`,
      });
      continue;
    }
    resetToMain();
    const { files, leftovers } = applyRemoval(item.name, item.value, {
      read: path => readFileSync(join(root, path), 'utf8'),
      write: (path, text) => writeFileSync(join(root, path), text),
      mentions: filesMentioning,
    });
    if (leftovers.length > 0) {
      resetToMain();
      report.repairs.push({
        fingerprint: `release-flag-${item.name}`,
        detail: `Release flag ${item.name} (owner ${item.owner}, ${item.issue}) is due for removal (${item.reason}, value ${item.value}) but the codemod cannot remove it safely: ${leftovers.slice(0, 10).join('; ')}. Remove the flag and its dead code by hand-written PR.`,
      });
      continue;
    }
    report.removed.push({
      name: item.name,
      value: item.value,
      pr: publish(item, files),
    });
    resetToMain();
  }

  if (reportPath)
    writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(
    `release-flag-sweep: ${report.removed.length} removal PR(s), ${report.repairs.length} repair job(s), ${report.skipped.length} skipped${report.paydown ? `, legacy paydown open (${ledger.legacy.length})` : ''}`
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();

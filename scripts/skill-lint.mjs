#!/usr/bin/env node
// Agent Skill linter (JOV-16167): every catalog-visible SKILL.md must be easy
// for an agent to find, cheap to load and pinned.
//
// Rules follow Anthropic's Agent Skills guidance and Uber's skill program
// (Nov 2026): a short description that says when to use the skill (it is the
// only part loaded up front), a body under 500 lines (details move to files
// read on demand), and no instruction to run unpinned remote code.
//
//   frontmatter          SKILL.md opens with a --- block
//   name                 name: is present, matches the directory, a-z 0-9 -
//   description          description: is present and at most 1024 characters
//   description-trigger  the description says when to use it ("Use when ...")
//   body-length          the body after the frontmatter is at most 500 lines
//   unpinned-runtime     npx without a version, @latest, or curl | sh
//
// Existing violations live in scripts/skill-lint.baseline.json. A ratchet: a
// skill may not add a rule, and a counted rule may not grow. --tighten lowers
// the baseline to the current state (never raises it). In CI --base holds a
// PR to the base commit's baseline too, so a PR cannot loosen its own gate.
// Skills vendored from scripts/skill-packs/packs.json are reported but not
// gated: their shape is fixed upstream, and the pack freshness job keeps them
// current.
//
//   node scripts/skill-lint.mjs             # check (exit 1 on a new violation)
//   node scripts/skill-lint.mjs --tighten   # shrink the baseline, never grow
//   node scripts/skill-lint.mjs --base <sha> # also hold to that commit's baseline
//   node scripts/skill-lint.mjs --json      # machine-readable report

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from './lib/child-process.mjs';
import { collectCatalogVisibleSkills } from './skill-catalog.mjs';

export const BASELINE_PATH = 'scripts/skill-lint.baseline.json';
export const BASELINE_SCHEMA = 'jovie-skill-lint-baseline/v1';
export const MAX_DESCRIPTION = 1024;
export const MAX_BODY_LINES = 500;
export const MAX_NAME = 64;
export const PACKS_PATH = 'scripts/skill-packs/packs.json';
const META = new Set(['path', 'vendored']);

const TRIGGER =
  /\b(use (it |this (skill )?)?(when|for|to|before|after|if|whenever|on)|when (the )?(user|you|asked|someone)|whenever|trigger(s|ed)? (on|by|when)|invoke|proactively|asks? (to|for|about))\b/i;
const UNPINNED = [
  {
    re: /\bnpx\s+(?:-y\s+|--yes\s+)?((?:@[\w.-]+\/)?[a-z0-9][\w.-]*)(?![\w.-]*@)/gi,
    why: 'npx without a version',
  },
  { re: /@latest\b/g, why: '@latest' },
  { re: /\bcurl\b[^\n|]*\|\s*(?:ba|z)?sh\b/g, why: 'curl piped to a shell' },
];

/** Minimal YAML frontmatter reader: scalars, plain multiline scalars, and | or > blocks. */
export function parseFrontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!match) return { data: null, body: text };
  const data = {};
  const lines = match[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const field = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(lines[i]);
    if (!field) continue;
    const [, key, raw] = field;
    if (/^[|>][-+]?$/.test(raw)) {
      const block = [];
      while (i + 1 < lines.length && /^(\s+|$)/.test(lines[i + 1])) {
        i += 1;
        block.push(lines[i].trim());
      }
      data[key] = block.join(raw.startsWith('>') ? ' ' : '\n').trim();
    } else if (
      raw === '' &&
      i + 1 < lines.length &&
      /^\s+\S/.test(lines[i + 1])
    ) {
      const block = [];
      let lookahead = i;
      while (
        lookahead + 1 < lines.length &&
        /^(\s+|$)/.test(lines[lookahead + 1])
      ) {
        lookahead += 1;
        block.push(lines[lookahead].trim());
      }
      const nonEmpty = block.filter(Boolean);
      const isNestedMapOrList = nonEmpty.every(
        line => /^-\s/.test(line) || /^[A-Za-z0-9_-]+:(?:\s|$)/.test(line)
      );
      if (!isNestedMapOrList) {
        i = lookahead;
        data[key] = nonEmpty.join(' ').trim();
      } else {
        data[key] = '';
      }
    } else {
      data[key] = raw.trim().replace(/^(['"])([\s\S]*)\1$/, '$2');
    }
  }
  return { data, body: text.slice(match[0].length) };
}

/** Violations for one SKILL.md: { rule: true | count }. */
export function lintSkill({ name, text }) {
  const found = {};
  const { data, body } = parseFrontmatter(text);
  if (!data) {
    found.frontmatter = true;
    return found;
  }
  if (
    !data.name ||
    data.name !== name ||
    data.name.length > MAX_NAME ||
    !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(data.name)
  ) {
    found.name = true;
  }
  const description = (data.description ?? '').replace(/\s+/g, ' ').trim();
  if (!description || description.length > MAX_DESCRIPTION) {
    found.description = true;
  }
  if (description && !TRIGGER.test(description)) {
    found['description-trigger'] = true;
  }
  const bodyLines = body.replace(/\n$/, '').split('\n').length;
  if (bodyLines > MAX_BODY_LINES) found['body-length'] = bodyLines;
  let unpinned = 0;
  for (const { re } of UNPINNED) unpinned += [...body.matchAll(re)].length;
  if (unpinned) found['unpinned-runtime'] = unpinned;
  return found;
}

/**
 * Pack name when the linted SKILL.md is a pack's copy, byte for byte. A Jovie
 * file that only shares a name with a pack skill (an override) is ours.
 */
export function vendoredPack(root, paths, text, packs) {
  for (const pack of packs) {
    for (const local of pack.localPaths ?? []) {
      const copy = paths.find(path => path.startsWith(`${local}/`));
      if (!copy) continue;
      if (copy === paths[0]) return pack.name;
      if (readFileSync(resolve(root, copy), 'utf8') === text) return pack.name;
    }
  }
  return null;
}

export function lintCatalog({ root = process.cwd() } = {}) {
  const packsPath = resolve(root, PACKS_PATH);
  const packs = existsSync(packsPath)
    ? JSON.parse(readFileSync(packsPath, 'utf8')).packs
    : [];
  const report = {};
  for (const skill of collectCatalogVisibleSkills({ root })) {
    const path = skill.paths[0];
    const text = readFileSync(resolve(root, path), 'utf8');
    const found = lintSkill({ name: basename(dirname(path)), text });
    if (!Object.keys(found).length) continue;
    const vendored = vendoredPack(root, skill.paths, text, packs);
    report[skill.name] = { path, ...(vendored ? { vendored } : {}), ...found };
  }
  return report;
}

function readBaseline(root) {
  const path = resolve(root, BASELINE_PATH);
  if (!existsSync(path)) return { schema: BASELINE_SCHEMA, skills: {} };
  const baseline = JSON.parse(readFileSync(path, 'utf8'));
  if (baseline.schema !== BASELINE_SCHEMA) {
    throw new Error(`${BASELINE_PATH}: expected schema ${BASELINE_SCHEMA}`);
  }
  return baseline;
}

/**
 * The baseline a PR is judged by: entries must exist at the base commit too,
 * and counts take the lower value, so a PR cannot loosen its own ratchet.
 */
export function strictest(head, base) {
  if (!base) return head;
  const skills = {};
  for (const [name, allowed] of Object.entries(head.skills)) {
    const kept = {};
    for (const [rule, limit] of Object.entries(allowed)) {
      const old = base.skills[name]?.[rule];
      if (old === undefined) continue;
      kept[rule] = typeof limit === 'number' ? Math.min(limit, old) : limit;
    }
    if (Object.keys(kept).length) skills[name] = kept;
  }
  return { ...head, skills };
}

function readBaseBaseline(root, sha) {
  const commit = spawnSync('git', ['cat-file', '-e', `${sha}^{commit}`], {
    cwd: root,
  });
  if (!sha || commit.status !== 0) {
    throw new Error(`--base ${sha ?? ''}: commit not found; fetch it first`);
  }
  const shown = spawnSync('git', ['show', `${sha}:${BASELINE_PATH}`], {
    cwd: root,
    encoding: 'utf8',
  });
  return shown.status === 0 ? JSON.parse(shown.stdout) : null;
}

/**
 * New violations (fail), improvements the baseline could absorb, and notes
 * on vendored packs, which are reported but fixed upstream, not here.
 */
export function compare(report, baseline) {
  const failures = [];
  const improvements = [];
  const vendored = [];
  for (const [name, found] of Object.entries(report)) {
    if (found.vendored) {
      vendored.push(found.vendored);
      continue;
    }
    const allowed = baseline.skills[name] ?? {};
    for (const [rule, value] of Object.entries(found)) {
      if (META.has(rule)) continue;
      const limit = allowed[rule];
      if (limit === undefined) {
        failures.push(`${found.path}: ${rule}${describe(rule, value)}`);
      } else if (typeof value === 'number' && value > limit) {
        failures.push(`${found.path}: ${rule} grew ${limit} -> ${value}`);
      }
    }
  }
  for (const [name, allowed] of Object.entries(baseline.skills)) {
    for (const [rule, limit] of Object.entries(allowed)) {
      const value = report[name]?.[rule];
      if (value === undefined || (typeof value === 'number' && value < limit)) {
        improvements.push(`${name}: ${rule} ${limit} -> ${value ?? 'fixed'}`);
      }
    }
  }
  return { failures, improvements, vendored };
}

function describe(rule, value) {
  if (rule === 'body-length') {
    return ` (${value} lines, max ${MAX_BODY_LINES}: move detail into files the skill reads on demand)`;
  }
  if (rule === 'description') {
    return ` (missing or over ${MAX_DESCRIPTION} characters)`;
  }
  if (rule === 'description-trigger') {
    return ' (say when to use it, e.g. "Use when ...")';
  }
  if (rule === 'unpinned-runtime') {
    return ` (${value}: pin a version instead of npx <pkg>, @latest or curl | sh)`;
  }
  if (rule === 'name') {
    return ` (must match the directory, a-z 0-9 -, at most ${MAX_NAME})`;
  }
  return '';
}

/** Baseline entries for the current report, Jovie-owned skills only. */
export function snapshot(report) {
  const skills = {};
  for (const [name, found] of Object.entries(report)) {
    if (found.vendored) continue;
    const kept = Object.fromEntries(
      Object.entries(found).filter(([rule]) => !META.has(rule))
    );
    if (Object.keys(kept).length) skills[name] = kept;
  }
  return { schema: BASELINE_SCHEMA, skills };
}

/** Lower the baseline to the current report; never raise or add. */
export function tighten(report, baseline) {
  const skills = {};
  for (const [name, allowed] of Object.entries(baseline.skills)) {
    const kept = {};
    for (const [rule, limit] of Object.entries(allowed)) {
      const value = report[name]?.vendored ? undefined : report[name]?.[rule];
      if (value === undefined) continue;
      kept[rule] = typeof value === 'number' ? Math.min(value, limit) : limit;
    }
    if (Object.keys(kept).length) skills[name] = kept;
  }
  return { ...baseline, skills };
}

function main(argv) {
  const root = process.cwd();
  const report = lintCatalog({ root });
  const baseIndex = argv.indexOf('--base');
  const headBaseline = readBaseline(root);
  const baseline =
    baseIndex === -1
      ? headBaseline
      : strictest(headBaseline, readBaseBaseline(root, argv[baseIndex + 1]));
  if (argv.includes('--json')) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return;
  }
  if (argv.includes('--tighten')) {
    const next = tighten(report, headBaseline);
    writeFileSync(
      resolve(root, BASELINE_PATH),
      `${JSON.stringify(next, null, 2)}\n`
    );
    console.log(`[skill-lint] baseline tightened to the current catalog`);
    return;
  }
  const { failures, improvements, vendored } = compare(report, baseline);
  if (vendored.length) {
    const packs = [...new Set(vendored)].sort().join(', ');
    console.log(
      `[skill-lint] skipped ${vendored.length} vendored skill(s) from ${packs}: their shape is fixed upstream`
    );
  }
  for (const line of improvements) {
    console.log(`[skill-lint] improved: ${line} (run --tighten to keep it)`);
  }
  if (failures.length === 0) {
    console.log(
      `[skill-lint] clean (${Object.keys(baseline.skills).length} skills carry baselined debt)`
    );
    return;
  }
  console.error('[skill-lint] blocked:');
  for (const line of failures) console.error(`  - ${line}`);
  process.exitCode = 1;
}

const invokedPath = process.argv[1]
  ? pathToFileURL(resolve(process.argv[1])).href
  : '';
if (import.meta.url === invokedPath) main(process.argv.slice(2));

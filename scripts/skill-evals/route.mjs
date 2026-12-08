#!/usr/bin/env node
// Skill routing evals (JOV-16167): does each skill's description still win
// the prompts it is meant for, and stay out of the ones it is not?
//
// An agent sees only a skill's name and description before it picks one, so
// the description is the routing surface. Each file in scripts/skill-evals/
// cases/ holds prompts for one skill: `should` prompts must rank that skill in
// the top K of the catalog, `shouldNot` prompts must not rank it first.
//
// The ranker is lexical (TF-IDF over name and description), not a model. It is
// a cheap, deterministic tripwire that runs on every PR: it catches a
// description that lost its key terms and a new skill that steals another's
// prompts. Whether the skill actually helps is judged by live.mjs, which runs
// the agent with and without it.
//
//   node scripts/skill-evals/route.mjs          # check (exit 1 on a miss)
//   node scripts/skill-evals/route.mjs --json   # per-skill results

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectCatalogVisibleSkills } from '../skill-catalog.mjs';
import { parseFrontmatter } from '../skill-lint.mjs';
import {
  changedPathsFromBase,
  formatInventorySummary,
  reconcileSkillEvalInventory,
} from './inventory.mjs';

export const CASES_DIR = 'scripts/skill-evals/cases';
export const CASE_SCHEMA = 'jovie-skill-eval/v1';
export const TOP_K = 3;
export const SOURCES = new Set(['golden', 'real', 'failure']);

const STOP = new Set(
  'a an and any are as at be by can do does for from has have how i if in into is it its me my of on or our that the their them this to up use used uses using via was we what when whenever which who why will with you your'.split(
    ' '
  )
);

/** Lowercase word stems, stopwords dropped. */
export function tokens(text) {
  const words = String(text)
    .toLowerCase()
    .matchAll(/[a-z0-9]+/g);
  return Array.from(words, match => match[0])
    .filter(word => word.length > 1 && !STOP.has(word))
    .map(stem);
}

function stem(word) {
  for (const suffix of ['ings', 'ing', 'ed', 's']) {
    if (suffix === 's' && word.endsWith('ss')) continue;
    if (word.endsWith(suffix) && word.length - suffix.length >= 3) {
      return word.slice(0, -suffix.length);
    }
  }
  return word;
}

/** Catalog skills with the text an agent sees before it picks one. */
export function loadCatalog({ root = process.cwd() } = {}) {
  return collectCatalogVisibleSkills({ root }).map(skill => {
    const text = readFileSync(resolve(root, skill.paths[0]), 'utf8');
    const description = parseFrontmatter(text).data?.description ?? '';
    return { name: skill.name, description };
  });
}

/** A ranker over the catalog: rank(prompt) returns names, best first. */
export function buildRanker(catalog) {
  const docs = catalog.map(({ name, description }) => {
    const words = [...tokens(name), ...tokens(name), ...tokens(description)];
    const tf = new Map();
    for (const word of words) tf.set(word, (tf.get(word) ?? 0) + 1);
    return { name, tf, size: words.length };
  });
  const df = new Map();
  for (const doc of docs) {
    for (const word of doc.tf.keys()) df.set(word, (df.get(word) ?? 0) + 1);
  }
  const idf = word => Math.log(1 + docs.length / (df.get(word) ?? docs.length));
  return prompt => {
    const asked = new Set(tokens(prompt));
    return docs
      .map(doc => {
        let score = 0;
        for (const word of asked) {
          const count = doc.tf.get(word);
          if (count) score += (1 + Math.log(count)) * idf(word);
        }
        return { name: doc.name, score: score / Math.sqrt(doc.size || 1) };
      })
      .filter(hit => hit.score > 0)
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
      .map(hit => hit.name);
  };
}

/** Case files, validated: a broken case must fail loudly, not be skipped. */
export function loadCases({ root = process.cwd() } = {}) {
  const dir = resolve(root, CASES_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter(file => file.endsWith('.json'))
    .sort()
    .map(file => {
      const where = `${CASES_DIR}/${file}`;
      const data = JSON.parse(readFileSync(resolve(dir, file), 'utf8'));
      if (data.schema !== CASE_SCHEMA) {
        throw new Error(`${where}: expected schema ${CASE_SCHEMA}`);
      }
      if (`${data.skill}.json` !== file) {
        throw new Error(`${where}: skill must match the file name`);
      }
      for (const kind of ['should', 'shouldNot']) {
        for (const item of data.routing?.[kind] ?? []) {
          if (!item.prompt || !SOURCES.has(item.source)) {
            throw new Error(
              `${where}: each ${kind} case needs a prompt and a source (${[...SOURCES].join(', ')})`
            );
          }
        }
      }
      return { ...data, file: where };
    });
}

/** Results per skill, and every miss with where the skill ranked. */
export function runRouting({ catalog, cases, k = TOP_K }) {
  const rank = buildRanker(catalog);
  const known = new Set(catalog.map(skill => skill.name));
  const results = [];
  const misses = [];
  for (const entry of cases) {
    if (!known.has(entry.skill)) {
      misses.push(`${entry.file}: no catalog skill named ${entry.skill}`);
      continue;
    }
    let passed = 0;
    let total = 0;
    for (const item of entry.routing?.should ?? []) {
      total += 1;
      const at = rank(item.prompt).indexOf(entry.skill);
      if (at !== -1 && at < k) passed += 1;
      else {
        misses.push(
          `${entry.skill}: should win "${item.prompt}" but ranked ${at === -1 ? 'nowhere' : at + 1}`
        );
      }
    }
    for (const item of entry.routing?.shouldNot ?? []) {
      total += 1;
      const top = rank(item.prompt)[0];
      if (top !== entry.skill) passed += 1;
      else misses.push(`${entry.skill}: should not win "${item.prompt}"`);
    }
    results.push({ skill: entry.skill, passed, total });
  }
  return { results, misses };
}

function main(argv) {
  const root = process.cwd();
  const strictExpiry = argv.includes('--strict-expiry');
  const changedPaths = strictExpiry
    ? undefined
    : changedPathsFromBase({ root });
  const failOnStale = strictExpiry
    ? true
    : changedPaths === null
      ? false
      : undefined;
  const catalog = loadCatalog({ root });
  const cases = loadCases({ root });
  const inventory = reconcileSkillEvalInventory({
    root,
    cases,
    changedPaths,
    failOnStale,
  });
  const { results, misses } = runRouting({ catalog, cases });
  const passed = results.reduce((sum, r) => sum + r.passed, 0);
  const total = results.reduce((sum, r) => sum + r.total, 0);
  if (argv.includes('--json')) {
    process.stdout.write(
      `${JSON.stringify({ inventory, results, misses }, null, 2)}\n`
    );
  } else {
    console.log(`[skill-evals] ${formatInventorySummary(inventory)}`);
    for (const warning of inventory.warnings) {
      console.warn(`  warn: ${warning}`);
    }
    for (const error of inventory.errors) {
      console.error(`  fail: ${error}`);
    }
  }
  const routingOk = misses.length === 0;
  if (routingOk && inventory.ok) {
    if (!argv.includes('--json')) {
      console.log(
        `[skill-evals] routing clean: ${passed}/${total} prompts across ${results.length} skills`
      );
    }
    return;
  }
  if (!inventory.ok) {
    if (!argv.includes('--json')) {
      console.error(
        '[skill-evals] inventory reconciliation failed; fix measurement before trusting green.'
      );
    }
    process.exitCode = 1;
  }
  if (!routingOk) {
    console.error(`[skill-evals] routing misses (${passed}/${total} passed):`);
    for (const line of misses) console.error(`  - ${line}`);
    console.error(
      '  Fix the skill description so it names what the prompt asks for, or move the prompt to the skill that should win.'
    );
    process.exitCode = 1;
  }
}

const invokedPath = process.argv[1]
  ? pathToFileURL(resolve(process.argv[1])).href
  : '';
if (import.meta.url === invokedPath) main(process.argv.slice(2));

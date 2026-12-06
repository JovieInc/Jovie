#!/usr/bin/env node
// Validate canon/truth.jsonl, enforce the never-averaged ratchet against the
// base branch, and keep canon/TRUTH.md rendered. `--write` re-renders.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  compareToBase,
  loadTruth,
  parseTruth,
  RENDER_PATH,
  renderTruth,
  TRUTH_PATH,
  validateTruth,
} from './registry.mjs';

const write = process.argv.includes('--write');
const truth = loadTruth();
const errors = validateTruth(truth);

function baseTruth() {
  const ref = process.env.TRUTH_BASE_REF || 'origin/main';
  try {
    const sha = execFileSync('git', ['merge-base', ref, 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return parseTruth(
      execFileSync('git', ['show', `${sha}:${TRUTH_PATH}`], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      })
    );
  } catch {
    return null; // first landing, or no base available locally
  }
}
const base = baseTruth();
if (base) errors.push(...compareToBase(base, truth));
else console.log(`truth: no ${TRUTH_PATH} on the base branch, ratchet skipped`);

const rendered = renderTruth(truth);
if (write) writeFileSync(RENDER_PATH, rendered);
else {
  let current = '';
  try {
    current = readFileSync(RENDER_PATH, 'utf8');
  } catch {}
  if (current !== rendered)
    errors.push(
      `${RENDER_PATH} is stale: run node scripts/truth/check.mjs --write`
    );
}

if (errors.length) {
  for (const e of errors) console.error(`truth: ${e}`);
  process.exit(1);
}
console.log(`truth: ${truth.entries.length} lines ok`);

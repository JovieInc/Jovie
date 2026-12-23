#!/usr/bin/env node
// Decide whether the skill-pack check is due (Tim 2026-12-23: weekly PRs).
//
// node-runtime-freshness.yml wakes daily for Node and Apple. This step reads
// the last finished skill-pack receipt so the skill packs move once a week on
// that same clock, and a bump PR waiting for review is not replaced meanwhile.
//
//   node scripts/skill-packs/cadence.mjs <prior receipt path>
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Half a day short of a week: GitHub starts this daily cron hours late by a
// varying amount, and a full seven days would slip to an eighth.
const WEEK_MS = 6.5 * 24 * 60 * 60 * 1000;

/** True when no finished check in the last week either moved or read the packs. */
export function isDue(receipt, now = new Date()) {
  if (receipt?.schema !== 'jovie-skill-pack-freshness/v1') return true;
  // Nothing moved and a source was unreadable: no PR exists, so try tomorrow.
  if (!receipt.changed && receipt.packs?.some(pack => pack.status === 'error'))
    return true;
  const age = now.getTime() - Date.parse(receipt.checkedAt);
  return !(age >= 0 && age < WEEK_MS);
}

/**
 * @param {string[]} argv
 * @param {{ env?: Record<string, string | undefined>, now?: Date }} [options]
 */
export function main(argv, { env = process.env, now = new Date() } = {}) {
  const [path] = argv;
  if (!path) throw new Error('usage: cadence.mjs <prior receipt path>');
  const prior = existsSync(path)
    ? JSON.parse(readFileSync(path, 'utf8'))
    : null;
  const due = env.FORCE === 'true' || isDue(prior, now);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `due=${due}\n`);
  console.log(
    `Skill packs ${due ? 'are due' : 'are not due'}; last finished check: ${prior?.checkedAt ?? 'none'}.`
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  main(process.argv.slice(2));

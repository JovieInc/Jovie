// Guard unbudgeted Jovie Bot (installation 112037986) API polling in workflows.
//
// Workflows that mint actions/create-github-app-token with JOVIE_BOT_PRIVATE_KEY
// must declare expected installation REST/GraphQL spend at the workflow top:
//
//   # jovie-bot-token-budget: 12 calls/run - Security Evidence dependency review + Ops fallback
//
// Undeclared mint sites are grandfathered in the ratchet and only shrink.

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const RATCHET_PATH = 'scripts/lib/github-app-token-budget.ratchet.json';
export const RATCHET_SCHEMA = 'jovie-github-app-token-budget-ratchet/v1';

const DECLARATION =
  /^\s*#\s*jovie-bot-token-budget:\s*(\d+)\s+calls\/run\s+-\s+(\S.*)$/m;
const BOT_MINT =
  /uses:\s*actions\/create-github-app-token@[^\n]+[\s\S]*?(?:JOVIE_BOT_PRIVATE_KEY|vars\.JOVIE_BOT_APP_ID)/m;

/** @param {string} source */
export function declaredBudget(source) {
  const match = DECLARATION.exec(source);
  return match ? { calls: Number(match[1]), reason: match[2].trim() } : null;
}

function empty() {
  return Object.fromEntries(['bot-mint-unbudgeted'].map(key => [key, 0]));
}

/**
 * @param {string} root
 * @returns {Record<string, Record<string, number>>}
 */
export function scanRepo(root) {
  const dir = join(root, '.github/workflows');
  /** @type {Record<string, Record<string, number>>} */
  const found = {};
  for (const file of readdirSync(dir).filter(name => name.endsWith('.yml'))) {
    const text = readFileSync(join(dir, file), 'utf8');
    if (!BOT_MINT.test(text)) continue;
    const counts = empty();
    if (!declaredBudget(text)) counts['bot-mint-unbudgeted'] = 1;
    found[file] = counts;
  }
  return found;
}

/** @returns {Record<string, Record<string, number>>} */
export function readRatchet(root) {
  const path = join(root, RATCHET_PATH);
  if (!existsSync(path))
    return /** @type {Record<string, Record<string, number>>} */ ({});
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  return /** @type {Record<string, Record<string, number>>} */ (
    raw.workflows ?? raw
  );
}

export function writeRatchet(root, workflows) {
  const path = join(root, RATCHET_PATH);
  writeFileSync(
    path,
    `${JSON.stringify({ schema: RATCHET_SCHEMA, workflows }, null, 2)}\n`
  );
}

export function tighten(ratchet, found) {
  const next = { ...ratchet };
  for (const [workflow, counts] of Object.entries(found)) {
    const prev = next[workflow] ?? empty();
    next[workflow] = {
      'bot-mint-unbudgeted': Math.min(
        prev['bot-mint-unbudgeted'] ?? 0,
        counts['bot-mint-unbudgeted'] ?? 0
      ),
    };
  }
  return next;
}

/**
 * @param {{ found: Record<string, Record<string, number>>, ratchet: Record<string, Record<string, number>> }} input
 */
export function check({ found, ratchet }) {
  const errors = [];
  for (const [workflow, counts] of Object.entries(found)) {
    const allowed = ratchet[workflow] ?? empty();
    if (
      (counts['bot-mint-unbudgeted'] ?? 0) >
      (allowed['bot-mint-unbudgeted'] ?? 0)
    ) {
      errors.push(
        `${workflow}: new Jovie Bot token mint without jovie-bot-token-budget declaration (installation 112037986)`
      );
    }
  }
  return errors;
}

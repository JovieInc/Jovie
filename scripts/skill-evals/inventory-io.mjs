import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PACKS_PATH } from '../skill-lint.mjs';

export const WAIVERS_SCHEMA = 'jovie-skill-eval-waivers/v1';
export const WAIVERS_PATH = 'scripts/skill-evals/waivers.json';
export const CASES_DIR = 'scripts/skill-evals/cases';
export const CASE_SCHEMA = 'jovie-skill-eval/v1';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Parse a strict calendar YYYY-MM-DD date as UTC midnight; returns null on invalid dates.
 * @param {unknown} value
 * @returns {Date | null}
 */
export function parseIsoDate(value) {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

/** @param {Date | string} now */
export function toIsoDay(now) {
  if (typeof now === 'string') {
    const parsed = parseIsoDate(now.slice(0, 10));
    if (parsed) return now.slice(0, 10);
  }
  const date = now instanceof Date ? now : new Date(now);
  return date.toISOString().slice(0, 10);
}

/** @param {{ root?: string }} [options] */
export function loadPacks({ root = process.cwd() } = {}) {
  const path = resolve(root, PACKS_PATH);
  if (!existsSync(path)) return [];
  const parsed = JSON.parse(readFileSync(path, 'utf8'));
  return Array.isArray(parsed?.packs) ? parsed.packs : [];
}

/** @param {{ root?: string }} [options] */
export function loadWaivers({ root = process.cwd() } = {}) {
  const path = resolve(root, WAIVERS_PATH);
  if (!existsSync(path)) {
    return {
      data: null,
      error: `measurement-missing: ${WAIVERS_PATH} not found`,
    };
  }
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      data: null,
      error: `measurement-missing: ${WAIVERS_PATH} is not valid JSON (${detail})`,
    };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      data: null,
      error: `measurement-missing: ${WAIVERS_PATH} must be a JSON object`,
    };
  }
  if (parsed.schema !== WAIVERS_SCHEMA) {
    return {
      data: null,
      error: `measurement-missing: ${WAIVERS_PATH} expected schema ${WAIVERS_SCHEMA}`,
    };
  }
  if (
    !parsed.waivers ||
    typeof parsed.waivers !== 'object' ||
    Array.isArray(parsed.waivers)
  ) {
    return {
      data: null,
      error: `measurement-missing: ${WAIVERS_PATH} requires a "waivers" object`,
    };
  }
  return { data: parsed, error: null };
}

/** @param {{ root?: string }} [options] */
export function readCaseEntries({ root = process.cwd() } = {}) {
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
      return { ...data, file: where };
    });
}

/** @param {{ root?: string }} [options] @returns {string[] | null} */
export function changedPathsFromBase({ root = process.cwd() } = {}) {
  if (process.env.JOVIE_CHANGED_PATHS !== undefined) {
    return process.env.JOVIE_CHANGED_PATHS.split(/\r?\n/u).filter(Boolean);
  }
  try {
    const git = args =>
      execFileSync('git', args, {
        cwd: root,
        maxBuffer: 64 * 1024 * 1024,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 10_000,
      }).trim();
    const baseRef =
      process.env.PR_DIFF_BASE ||
      `origin/${process.env.GITHUB_BASE_REF || 'main'}`;
    const base = git(['merge-base', baseRef, 'HEAD']);
    const committed = git(['diff', '--name-only', base, 'HEAD'])
      .split('\n')
      .filter(Boolean);
    const working = git(['diff', '--name-only', 'HEAD'])
      .split('\n')
      .filter(Boolean);
    return [...new Set([...committed, ...working])];
  } catch {
    return null;
  }
}

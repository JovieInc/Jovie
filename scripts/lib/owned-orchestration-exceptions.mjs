import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const EXCEPTIONS_PATH =
  'canon/owned-orchestration-growth-exceptions.json';
export const EXCEPTIONS_SCHEMA =
  'jovie-owned-orchestration-growth-exceptions/v1';
const LINEAR = /^https:\/\/linear\.app\/jovie\/issue\/(JOV-\d+)/;

/**
 * @returns {{ paths: Set<string>, errors: string[] }}
 */
export function loadExceptions(root) {
  const full = join(root, EXCEPTIONS_PATH);
  if (!existsSync(full)) {
    return { paths: new Set(), errors: [] };
  }
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(full, 'utf8'));
  } catch {
    return {
      paths: new Set(),
      errors: [`${EXCEPTIONS_PATH} is not valid JSON`],
    };
  }
  if (parsed?.schema !== EXCEPTIONS_SCHEMA) {
    return {
      paths: new Set(),
      errors: [`${EXCEPTIONS_PATH}: schema must be ${EXCEPTIONS_SCHEMA}`],
    };
  }
  const paths = new Set();
  const errors = [];
  for (const [index, entry] of (parsed.entries ?? []).entries()) {
    const path = entry?.path?.trim();
    const reason = entry?.reason?.trim();
    const linear = entry?.linear?.trim();
    if (!path || !reason || reason.length < 12) {
      errors.push(
        `${EXCEPTIONS_PATH}: entries[${index}] needs path and reason (≥12 chars)`
      );
      continue;
    }
    if (!linear || !LINEAR.test(linear)) {
      errors.push(
        `${EXCEPTIONS_PATH}: entries[${index}] needs linear URL (https://linear.app/jovie/issue/JOV-…)`
      );
      continue;
    }
    paths.add(path.replace(/^\.\//, ''));
  }
  return { paths, errors };
}

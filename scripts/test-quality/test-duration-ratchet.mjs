import { readFileSync } from 'node:fs';
import { normalize } from 'node:path/posix';

export function durationKey({
  kind,
  file,
  title,
  project = '',
  occurrence = 0,
}) {
  if (
    typeof file !== 'string' ||
    !file ||
    normalize(file) !== file ||
    /^(?:\/|\.{1,2}(?:\/|$))|\\/u.test(file) ||
    typeof project !== 'string' ||
    !Number.isSafeInteger(occurrence) ||
    occurrence < 0 ||
    !(
      (kind === 'file' && title === '' && occurrence === 0) ||
      (kind === 'case' && typeof title === 'string' && title.length)
    )
  ) {
    throw new Error('invalid timing identity');
  }
  return JSON.stringify([kind, project, file, title, occurrence]);
}

function validatePolicy(policy) {
  const { caseMs, fileMs, exceptions } = policy;
  if (
    ![caseMs, fileMs].every(ms => Number.isSafeInteger(ms) && ms > 0) ||
    !exceptions ||
    typeof exceptions !== 'object' ||
    Array.isArray(exceptions)
  ) {
    throw new Error('invalid duration policy');
  }
  for (const [key, limit] of Object.entries(exceptions)) {
    const [kind, project, file, title, occurrence] = JSON.parse(key);
    const budget = kind === 'case' ? caseMs : fileMs;
    if (
      durationKey({ kind, project, file, title, occurrence }) !== key ||
      !Number.isSafeInteger(limit) ||
      limit <= budget
    ) {
      throw new Error(`invalid duration exception: ${key}`);
    }
  }
}

export function checkPolicyTightened(base, next) {
  validatePolicy(base);
  validatePolicy(next);
  if (next.caseMs > base.caseMs || next.fileMs > base.fileMs) {
    throw new Error('duration budget increased');
  }
  for (const [key, limit] of Object.entries(next.exceptions)) {
    if (!Object.hasOwn(base.exceptions, key) || limit > base.exceptions[key]) {
      throw new Error(`new or increased exception: ${key}`);
    }
  }
}

export function checkDurations(policy, rows) {
  validatePolicy(policy);
  if (!Array.isArray(rows) || !rows.length) throw new Error('no timing rows');
  const seen = new Set();
  const violations = [];
  for (const row of rows) {
    const key = durationKey(row);
    if (seen.has(key)) throw new Error(`duplicate timing key: ${key}`);
    seen.add(key);
    if (!Number.isFinite(row.durationMs) || row.durationMs < 0) {
      throw new Error(`invalid duration: ${key}`);
    }
    const limitMs =
      policy.exceptions[key] ??
      (row.kind === 'case' ? policy.caseMs : policy.fileMs);
    if (row.durationMs > limitMs) violations.push({ ...row, limitMs });
  }
  return violations;
}

if (import.meta.main) {
  try {
    const [profile, policyPath, basePath, reportPath] = process.argv.slice(2);
    if (process.argv.length !== 6) {
      throw new Error(
        'usage: node scripts/test-quality/test-duration-ratchet.mjs PROFILE POLICY TRUSTED_BASE_POLICY REPORT'
      );
    }
    const load = path => JSON.parse(readFileSync(path, 'utf8'));
    const policy = load(policyPath);
    const base = load(basePath);
    const report = load(reportPath);
    if (
      [report.profile, policy.profile, base.profile].some(p => p !== profile) ||
      report.complete !== true
    ) {
      throw new Error('incomplete or incompatible timing report');
    }
    checkPolicyTightened(base, policy);
    const violations = checkDurations(policy, report.rows);
    for (const row of violations) {
      console.error(
        `${durationKey(row)}: ${Math.ceil(row.durationMs)}ms > ${row.limitMs}ms`
      );
    }
    console.log(
      `${report.rows.length} timing rows; ${violations.length} over budget`
    );
    process.exitCode = Number(violations.length > 0);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

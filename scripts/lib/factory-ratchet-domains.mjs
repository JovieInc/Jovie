/**
 * Domain kinds, lock rules, weekly candidates, and board rows (CAMT-90).
 * Agents cannot edit their own ratchet checks. Swarms stay held this pass.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const CANDIDATES_PATH = '.github/factory/ratchet-candidates.json';
export const CANDIDATES_SCHEMA = 'jovie.factory-ratchet-candidates/v1';
export const DOMAIN_KINDS = Object.freeze([
  'cost',
  'performance',
  'reliability',
  'quality',
  'marketing',
]);
export const LOCK_RULES = Object.freeze(['shrink-only', 'grow-only']);
export const PROTECTED_CHECKS = Object.freeze([
  'scripts/factory-ratchet-registry-check.mjs',
  'scripts/lib/factory-ratchet-registry.mjs',
  'scripts/lib/factory-ratchet-forecast.mjs',
  'scripts/lib/factory-cost-ratchets.mjs',
  'scripts/lib/factory-ratchet-domains.mjs',
]);

const NAMED_DOMAIN = Object.freeze({
  'merges-per-hour-24h': 'performance',
  'merges-per-hour-7d': 'performance',
  'clean-merges-per-hour-24h': 'performance',
  'required-gate-decided-red-24h': 'reliability',
  'required-gate-decided-red-7d': 'reliability',
  'mq-failure-rate': 'reliability',
  'pr-check-time': 'reliability',
  'design-system-baseline': 'quality',
  'agents-md-budget': 'quality',
  'escalation-count': 'quality',
  'warn-only-inventory': 'quality',
  'harness-lock-in-rows': 'quality',
});

export function lockRuleFor(direction) {
  return direction === 'higher' ? 'grow-only' : 'shrink-only';
}

export function domainFor(entry) {
  if (DOMAIN_KINDS.includes(entry?.kind)) return entry.kind;
  if (entry?.kind === 'cost') return 'cost';
  if (entry?.kind === 'ratchet') return 'quality';
  return NAMED_DOMAIN[entry?.id] ?? 'quality';
}

export function stampEntry(entry) {
  return {
    ...entry,
    kind: entry.kind === 'named-metric' ? domainFor(entry) : entry.kind,
    lockRule: entry.lockRule ?? lockRuleFor(entry.direction),
  };
}

export function stampRegistry(registry) {
  return {
    ...registry,
    selfEdit: 'forbidden',
    swarm: 'held',
    entries: (registry.entries ?? []).map(stampEntry),
  };
}

export function isBoardKind(kind) {
  return (
    kind === 'named-metric' || kind === 'ratchet' || DOMAIN_KINDS.includes(kind)
  );
}

export function isLiveMetric(entry) {
  if (entry?.freshness !== 'live') return false;
  return (
    entry.kind === 'named-metric' ||
    entry.kind === 'cost' ||
    DOMAIN_KINDS.includes(entry.kind)
  );
}

export function boardRows(registry) {
  return (registry.entries ?? [])
    .filter(entry => entry.kind !== 'ratchet')
    .map(entry => ({
      id: entry.id,
      kind: domainFor(entry),
      direction: entry.direction,
      value: entry.current ?? null,
      target: entry.target,
      freshness: entry.freshness,
      lastUpdated: entry.lastUpdated,
      projection: entry.forecast?.projected ?? null,
      owner: entry.owner,
      lockRule: entry.lockRule ?? lockRuleFor(entry.direction),
    }));
}

export function missingLockRules(registry) {
  const errors = [];
  for (const entry of registry?.entries ?? []) {
    if (!LOCK_RULES.includes(entry?.lockRule))
      errors.push(
        `${entry?.id ?? 'entry'}: lockRule must be shrink-only|grow-only`
      );
    const expected = lockRuleFor(entry?.direction);
    if (entry?.lockRule && entry.lockRule !== expected)
      errors.push(
        `${entry.id}: lockRule ${entry.lockRule} does not match direction ${entry.direction}`
      );
  }
  if (registry?.selfEdit !== 'forbidden')
    errors.push('registry selfEdit must be forbidden');
  return errors;
}

export function checkCandidates(repoRoot) {
  const errors = [];
  const path = join(repoRoot, CANDIDATES_PATH);
  if (!existsSync(path)) return [`missing ${CANDIDATES_PATH}`];
  let file;
  try {
    file = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    return [`${CANDIDATES_PATH} is invalid JSON: ${error.message}`];
  }
  if (file.schema !== CANDIDATES_SCHEMA)
    errors.push(`candidates schema must be ${CANDIDATES_SCHEMA}`);
  if (file.relay !== 'tim') errors.push('candidates relay must be tim');
  if (file.ycAgent !== 'do-not-contact')
    errors.push('candidates must not contact the YC agent');
  if (file.swarm !== 'held') errors.push('candidates swarm must stay held');
  if (!Array.isArray(file.candidates))
    return [...errors, 'candidates must be an array'];
  const ranks = new Set();
  for (const [index, item] of file.candidates.entries()) {
    const at = `candidates[${index}]`;
    if (!item?.id) errors.push(`${at}: id is required`);
    if (!Number.isInteger(item?.rank) || item.rank < 1)
      errors.push(`${at}: rank must be a positive integer`);
    if (ranks.has(item?.rank)) errors.push(`${at}: duplicate rank`);
    ranks.add(item?.rank);
    if (
      typeof item?.why !== 'string' ||
      item.why.trim() === '' ||
      item.why.includes('\n')
    )
      errors.push(`${at}: why must be one line`);
    for (const field of [
      'rationale',
      'baseline',
      'payoff',
      'cost',
      'owner',
      'kind',
    ]) {
      if (item?.[field] === undefined || item[field] === '')
        errors.push(`${at}: ${field} is required`);
    }
    if (item?.kind && !DOMAIN_KINDS.includes(item.kind))
      errors.push(`${at}: kind must be a domain kind`);
    if (item?.worthIt !== true)
      errors.push(`${at}: only worth-it candidates belong in the ranked list`);
  }
  for (const item of file.skipped ?? []) {
    if (item?.worthIt !== false)
      errors.push(
        `${item?.id ?? 'skipped'}: skipped candidates must set worthIt false`
      );
  }
  return errors;
}

export function selfEditViolations(
  changedFiles,
  ownedCheckFiles = PROTECTED_CHECKS
) {
  const changed = new Set(changedFiles ?? []);
  return ownedCheckFiles.filter(path => changed.has(path));
}

export function lockWin(previous, landed, lockRule) {
  if (typeof landed !== 'number' || !Number.isFinite(landed))
    return { ok: false, reason: 'landed level must be a finite number' };
  if (
    lockRule === 'shrink-only' &&
    typeof previous === 'number' &&
    landed > previous
  )
    return {
      ok: false,
      reason: 'shrink-only: landed level is above the locked ceiling',
      ceiling: previous,
    };
  if (
    lockRule === 'grow-only' &&
    typeof previous === 'number' &&
    landed < previous
  )
    return {
      ok: false,
      reason: 'grow-only: landed level is below the locked floor',
      floor: previous,
    };
  if (!LOCK_RULES.includes(lockRule))
    return { ok: false, reason: 'lockRule must be shrink-only|grow-only' };
  return { ok: true, locked: landed };
}

const CHECK_PHRASES = Object.freeze({
  'scripts/factory-ratchet-registry-check.mjs': ['checkRegistry', '--check'],
  'scripts/lib/factory-ratchet-registry.mjs': [
    'missingLockRules',
    'checkCandidates',
    'selfEdit',
  ],
  'scripts/lib/factory-ratchet-forecast.mjs': ['missingForecasts'],
  'scripts/lib/factory-cost-ratchets.mjs': ['lockCostLevel', 'shrink-only'],
  'scripts/lib/factory-ratchet-domains.mjs': [
    'selfEditViolations',
    'do-not-contact',
  ],
});

export function missingProtectedChecks(repoRoot) {
  const errors = [];
  for (const [path, phrases] of Object.entries(CHECK_PHRASES)) {
    const full = join(repoRoot, path);
    if (!existsSync(full)) {
      errors.push(`protected check ${path} is missing`);
      continue;
    }
    const text = readFileSync(full, 'utf8');
    for (const phrase of phrases) {
      if (!text.includes(phrase))
        errors.push(`protected check ${path} lost ${phrase}`);
    }
  }
  return errors;
}

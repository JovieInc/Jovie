/**
 * Paths and discovery for the factory ratchet registry (CAMT-90).
 */
import { execFileSync } from 'node:child_process';

export const REGISTRY_SCHEMA = 'jovie.factory-ratchets/v1';
export const REGISTRY_PATH = '.github/factory/ratchets.json';
export const EMIT_PATH = 'docs/metrics/factory-ratchets-latest.json';
export const NAMED_METRICS_PATH = 'docs/metrics/factory-named-metrics.json';
export const COST_METRICS_PATH = 'docs/metrics/factory-cost-metrics.json';
export const HARNESS_LOCK_IN_PATH = 'docs/metrics/factory-harness-lock-in.json';
export const HARNESS_LOCK_IN_ID = 'harness-lock-in-rows';
export const CANDIDATES_PATH = '.github/factory/ratchet-candidates.json';
export const SHIPPING_SLO_LATEST_PATH = 'docs/metrics/shipping-slo-latest.json';
export const SHIPPING_SLO_BASELINE_PATH =
  'docs/metrics/shipping-slo-baseline.json';
export const DESIGN_SYSTEM_COMPILE_PATH =
  'apps/web/tests/unit/design-system/design-system-compile.baseline.json';
export const DOC_FRESHNESS_PATH = 'docs/doc-freshness-registry.json';
export const AGENTS_MAP_PATH = 'AGENTS.md';

export const REQUIRED_FIELDS = Object.freeze([
  'id',
  'name',
  'measures',
  'direction',
  'current',
  'target',
  'owner',
  'source',
  'lastUpdated',
  'slaMinutes',
  'kind',
  'lockRule',
]);

export const NAMED_METRIC_IDS = Object.freeze([
  'merges-per-hour-24h',
  'merges-per-hour-7d',
  'clean-merges-per-hour-24h',
  'required-gate-decided-red-24h',
  'required-gate-decided-red-7d',
  'mq-failure-rate',
  'pr-check-time',
  'design-system-baseline',
  'agents-md-budget',
  'escalation-count',
  'warn-only-inventory',
]);

export const COST_METRIC_IDS = Object.freeze([
  'cost-vercel-team',
  'cost-neon-org',
  'cost-ci-minutes',
  'cost-model-api',
  'cost-prod-cdn-requests',
  'cost-summer-blob-ops',
  'cost-cdn-observability-usd',
]);

const SKIP_PATH =
  /(?:^|\/)(?:__tests__|fixtures|node_modules)\/|\.(?:test|spec)\.[^/]+$/u;

const EXTRA_RATCHET_PATHS = Object.freeze([
  'docs/metrics/shipping-slo-baseline.json',
  'scripts/company-guards/size-baseline.json',
  'scripts/company-guards/metric-owners-baseline.json',
  'scripts/test-quality/ratchets.json',
]);

export function isRatchetPath(path) {
  if (typeof path !== 'string' || path === '' || SKIP_PATH.test(path))
    return false;
  if (path === REGISTRY_PATH || path === EMIT_PATH || path === CANDIDATES_PATH)
    return false;
  const base = path.split('/').pop() ?? '';
  if (path.endsWith('.json') && /ratchet/iu.test(base)) return true;
  if (
    path.startsWith('apps/web/tests/unit/design-system/') &&
    path.endsWith('.baseline.json')
  )
    return true;
  if (path.startsWith('scripts/invariants/') && path.endsWith('.baseline.json'))
    return true;
  if (
    path.startsWith('scripts/anti-slop/prose-ratchet/') &&
    path.endsWith('.json')
  )
    return true;
  if (
    path.startsWith('apps/web/') &&
    path.endsWith('.baseline.json') &&
    /ratchet/iu.test(base)
  )
    return true;
  return EXTRA_RATCHET_PATHS.includes(path);
}

export function listTrackedFiles(repoRoot) {
  const out = execFileSync('git', ['-C', repoRoot, 'ls-files', '-z'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return out.split('\0').filter(Boolean);
}

export function discoverRatchetPaths(
  repoRoot,
  files = listTrackedFiles(repoRoot)
) {
  return [...new Set(files.filter(isRatchetPath))].sort();
}

export function ratchetIdForPath(path) {
  return path
    .replace(/^\.\//u, '')
    .replace(/\.json$/u, '')
    .replace(/[^a-zA-Z0-9]+/gu, '-')
    .replace(/^-|-$/gu, '')
    .toLowerCase();
}

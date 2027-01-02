#!/usr/bin/env node
// Fail closed when production lags main longer than a bounded minute window.
// Complements scripts/release-lag-check.mjs (hour-scale dead-man) on the
// Production Controller bind path so superseded skips cannot look green.
import {
  PRODUCTION_BUILD_INFO_URL,
  productionStaleness,
} from './staging-supersession-policy.mjs';

export const DEFAULT_MAX_LAG_MINUTES = 120;
const SHA = /^[0-9a-f]{40}$/;

export function evaluateProductionLagMinutes({
  liveSha,
  compare,
  nowMs,
  maxLagMinutes = DEFAULT_MAX_LAG_MINUTES,
}) {
  const staleness = productionStaleness({ liveSha, compare, nowMs });
  if (!staleness.stale)
    return { ok: true, reason: staleness.reason, staleness };
  const ageSeconds = staleness.unshippedAgeSeconds;
  if (!Number.isFinite(ageSeconds))
    return { ok: false, reason: staleness.reason, staleness };
  const limitSeconds = maxLagMinutes * 60;
  if (ageSeconds <= limitSeconds) {
    return {
      ok: true,
      reason: `production stale but within ${maxLagMinutes}m guard (${ageSeconds}s)`,
      staleness,
    };
  }
  return {
    ok: false,
    reason: `production lags main for ${Math.round(ageSeconds / 60)}m (limit ${maxLagMinutes}m): ${staleness.reason}`,
    staleness,
    stalledMinutes: Math.round(ageSeconds / 60),
  };
}

export function assertProductionLagWithinBound({
  repository,
  api,
  fetchJson,
  maxLagMinutes = DEFAULT_MAX_LAG_MINUTES,
  nowMs = Date.now(),
}) {
  const currentMainSha = api(`repos/${repository}/git/ref/heads/main`)?.object
    ?.sha;
  if (!SHA.test(currentMainSha ?? ''))
    throw new Error('production lag guard could not read current main');
  let liveSha;
  try {
    liveSha = fetchJson(PRODUCTION_BUILD_INFO_URL)?.commitSha;
  } catch {
    liveSha = undefined;
  }
  const compare = SHA.test(liveSha ?? '')
    ? api(`repos/${repository}/compare/${liveSha}...${currentMainSha}`)
    : undefined;
  const verdict = evaluateProductionLagMinutes({
    liveSha,
    compare,
    nowMs,
    maxLagMinutes,
  });
  if (verdict.ok) return verdict;
  throw new Error(verdict.reason);
}

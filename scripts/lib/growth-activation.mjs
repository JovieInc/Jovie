/**
 * Growth-loop activation number (JOV-18453 slice 1).
 *
 * One event every loop and experiment reports against. Canon lives in
 * canon/growth-activation.json; SQL authority stays in the app (activatedUserSql).
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const ACTIVATION_SCHEMA = 'jovie.growth-activation/v1';
export const ACTIVATION_PATH = 'canon/growth-activation.json';

/**
 * @typedef {{
 *   schema: string,
 *   id: string,
 *   definition: string,
 *   authority: {
 *     metricsRegistryId?: string,
 *     sqlOwner?: string,
 *     funnelStage?: string,
 *   },
 *   baseline: {
 *     measuredAt?: string,
 *     source?: string,
 *     allTime?: { successes?: number, trials?: number, rate?: number | null },
 *   },
 *   reporting?: { experimentPrimaryMetricField?: string },
 * }} GrowthActivation
 */

/** @returns {{ activation: GrowthActivation | null, parseErrors: string[] }} */
export function loadGrowthActivation(root) {
  const path = join(root, ACTIVATION_PATH);
  if (!existsSync(path)) {
    return { activation: null, parseErrors: [`${ACTIVATION_PATH} missing`] };
  }
  const parseErrors = [];
  let activation = null;
  try {
    activation = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    parseErrors.push(`${ACTIVATION_PATH} is not valid JSON`);
  }
  return { activation, parseErrors };
}

/** @param {{ activation: GrowthActivation | null, parseErrors?: string[] }} registry */
export function validateGrowthActivation(registry) {
  const errors = [...(registry?.parseErrors ?? [])];
  const a = registry?.activation;
  if (a?.schema !== ACTIVATION_SCHEMA) {
    errors.push(`schema must be ${ACTIVATION_SCHEMA}`);
  }
  if (typeof a?.id !== 'string' || !/^[a-z][a-z0-9_]*$/u.test(a.id)) {
    errors.push('activation.id must be snake_case');
  }
  if (typeof a?.definition !== 'string' || !a.definition.trim()) {
    errors.push('activation.definition is required');
  }
  const authority = a?.authority ?? {};
  if (authority.metricsRegistryId !== a?.id) {
    errors.push('authority.metricsRegistryId must match activation.id');
  }
  if (!authority.sqlOwner || !authority.funnelStage) {
    errors.push('authority.sqlOwner and authority.funnelStage are required');
  }
  const baseline = a?.baseline ?? {};
  if (!baseline.measuredAt || !baseline.source) {
    errors.push('baseline.measuredAt and baseline.source are required');
  }
  const all = baseline.allTime ?? {};
  if (
    typeof all.successes !== 'number' ||
    typeof all.trials !== 'number' ||
    (all.rate !== null && typeof all.rate !== 'number')
  ) {
    errors.push(
      'baseline.allTime needs numeric successes/trials and rate|null'
    );
  }
  return errors;
}

/**
 * @param {string} primaryMetricValue value from growth-experiments.jsonl
 * @param {{ activation: GrowthActivation | null }} registry
 */
export function isCanonicalActivationMetric(primaryMetricValue, registry) {
  const id = registry?.activation?.id;
  if (!id || !primaryMetricValue) return false;
  return primaryMetricValue === id;
}

/** Funnel stage id loops must use in metrics.activated (authority.funnelStage). */
export function activationFunnelStage(registry) {
  return registry?.activation?.authority?.funnelStage ?? 'onboarding_complete';
}

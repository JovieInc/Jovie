/**
 * Loop unit economics at design time (JOV-18453).
 */

import { existsSync, readFileSync } from 'node:fs';

/**
 * @typedef {{
 *   costPerActivatedCreatorUsd: number | 'TODO',
 *   rewardOrOfferCostUsd: number | 'TODO',
 *   paybackAssumptions: string,
 *   fraudOrAbuseCapLogic: string,
 *   planPriceUsd: number | 'TODO',
 * }} UnitEconomics
 */

export const UNIT_ECONOMICS_TODO = 'TODO';

export const BRIEF_UNIT_ECONOMICS_HEADING = '## Unit economics';

export const BRIEF_UNIT_ECONOMICS_LABELS = Object.freeze([
  'Cost per activated creator (USD)',
  'Reward or offer cost (USD)',
  'Payback assumptions',
  'Fraud or abuse cap logic',
  'Plan price used (USD)',
]);

const nonEmpty = v => typeof v === 'string' && v.trim().length > 0;

/** @param {unknown} value @param {string} at */
function validateUsdOrTodoSlot(value, at) {
  if (value === UNIT_ECONOMICS_TODO) return [];
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0)
    return [];
  return [`${at} must be a non-negative number or "${UNIT_ECONOMICS_TODO}"`];
}

/** @param {unknown} ue @param {string} at */
export function validateUnitEconomics(ue, at) {
  const errors = [];
  if (!ue || typeof ue !== 'object' || Array.isArray(ue)) {
    errors.push(`${at}: unitEconomics object is required`);
    return errors;
  }
  const row = /** @type {UnitEconomics} */ (/** @type {object} */ (ue));
  for (const field of [
    'costPerActivatedCreatorUsd',
    'rewardOrOfferCostUsd',
    'planPriceUsd',
  ]) {
    errors.push(...validateUsdOrTodoSlot(row[field], `${at}.${field}`));
  }
  for (const field of ['paybackAssumptions', 'fraudOrAbuseCapLogic']) {
    if (!nonEmpty(row[field])) {
      errors.push(`${at}.${field} is required`);
    }
  }
  return errors;
}

/** @param {UnitEconomics} ue */
export function unitEconomicsForHash(ue) {
  return {
    costPerActivatedCreatorUsd: ue.costPerActivatedCreatorUsd,
    fraudOrAbuseCapLogic: ue.fraudOrAbuseCapLogic,
    paybackAssumptions: ue.paybackAssumptions,
    planPriceUsd: ue.planPriceUsd,
    rewardOrOfferCostUsd: ue.rewardOrOfferCostUsd,
  };
}

/** @param {string} filePath */
export function validateBriefUnitEconomics(filePath) {
  const errors = [];
  if (!existsSync(filePath)) {
    errors.push(`${filePath}: brief file missing`);
    return errors;
  }
  const text = readFileSync(filePath, 'utf8');
  if (!text.includes(BRIEF_UNIT_ECONOMICS_HEADING)) {
    errors.push(
      `${filePath}: missing "${BRIEF_UNIT_ECONOMICS_HEADING}" section`
    );
  }
  for (const label of BRIEF_UNIT_ECONOMICS_LABELS) {
    if (!text.includes(label)) {
      errors.push(`${filePath}: unit economics missing "${label}"`);
    }
  }
  return errors;
}

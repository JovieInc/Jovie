/**
 * Growth-loop contract and auto-start gate records (JOV-18453).
 *
 * Loop version hash: channel + audience + offer + front door + copy template,
 * unitEconomics (+ referralCommission when set; positioning variants for positioning-hero).
 * Gate records are append-only lines in canon/growth-loop-gate-records.jsonl.
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  unitEconomicsForHash,
  validateBriefUnitEconomics,
  validateUnitEconomics,
} from './growth-loop-unit-economics.mjs';

export {
  BRIEF_UNIT_ECONOMICS_HEADING,
  BRIEF_UNIT_ECONOMICS_LABELS,
  UNIT_ECONOMICS_TODO,
  validateBriefUnitEconomics,
  validateUnitEconomics,
} from './growth-loop-unit-economics.mjs';

/**
 * @typedef {{
 *   channel: string,
 *   audienceSource?: string,
 *   offerId?: string,
 *   frontDoorRoute?: string,
 *   copyTemplateId?: string | null,
 *   copyTemplateSlot?: string | null,
 *   positioningVariantsSha256?: string,
 *   referralCommission?: { revenueSharePercent: number, durationMonths: number },
 *   unitEconomics?: UnitEconomics,
 * }} LoopContractInputs
 *
 * @typedef {{
 *   costPerActivatedCreatorUsd: number | 'TODO',
 *   rewardOrOfferCostUsd: number | 'TODO',
 *   paybackAssumptions: string,
 *   fraudOrAbuseCapLogic: string,
 *   planPriceUsd: number | 'TODO',
 * }} UnitEconomics
 */

/**
 * @typedef {{
 *   audienceSource?: string,
 *   offer?: { id?: string, label?: string },
 *   frontDoor?: { route?: string },
 *   copyTemplateId?: string | null,
 *   copyTemplateSlot?: string | null,
 *   goldenPathTestId?: string,
 *   briefPath?: string,
 *   gates?: string[],
 *   expansion?: Array<{ maxPerDay?: number, maxPerWeek?: number }>,
 *   referralCommission?: {
 *     revenueSharePercent?: number,
 *     durationMonths?: number,
 *     perConversionCapUsd?: number | null,
 *   },
 *   unitEconomics?: UnitEconomics,
 * }} LoopContract
 */

/**
 * @typedef {{
 *   id: string,
 *   status?: string,
 *   channel: string,
 *   outbound?: boolean,
 *   spendCapUsd?: number,
 *   approval?: { by?: string, at?: string },
 *   guardrail?: { metric?: string, threshold?: number },
 *   contract?: LoopContract,
 * }} GrowthLoopEntry
 */

/**
 * @typedef {{
 *   loopId?: string,
 *   loopVersionSha256?: string,
 *   gate?: string,
 *   verdict?: string,
 *   at?: string,
 *   source?: string,
 *   rationale?: string,
 *   reviewerModel?: string,
 *   findings?: string,
 *   reviewOnly?: boolean,
 *   unitEconomicsReviewed?: boolean,
 * }} GateRecordRow
 */

/** @typedef {{ schema?: string, neonReviewerModel?: string }} GateRecordsHeader */

export const GATE_RECORDS_SCHEMA = 'jovie-growth-loop-gate-records/v1';
export const GATE_RECORDS_PATH = 'canon/growth-loop-gate-records.jsonl';

/** Gates that block outreach auto-start when red or missing a pass record. */
export const BLOCKING_AUTO_START_GATES = Object.freeze([
  'tim_approval',
  'golden_path',
  'consent_compliance',
  'simulated_yes',
  'existing_relationship',
  'acquisition_eligibility',
  'yc_validation',
  'neon_review',
]);

export const RECORD_GATES = Object.freeze(['yc_validation', 'neon_review']);

const IMPLEMENTATION_GATES = Object.freeze(['yc_validation', 'neon_review']);

const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SHA256_RE = /^[a-f0-9]{64}$/;
const nonEmpty = v => typeof v === 'string' && v.trim().length > 0;

function canonical(value) {
  return JSON.stringify(value, (_key, v) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return v;
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map(key => [key, v[key]])
    );
  });
}

/** @param {LoopContractInputs} inputs */
export function loopVersionSha256(inputs) {
  return createHash('sha256').update(canonical(inputs)).digest('hex');
}

/** @param {GrowthLoopEntry} loop @param {string | null} [root] */
export function loopVersionSha256FromEntry(loop, root = null) {
  const c = loop?.contract ?? {};
  const offer = c.offer ?? {};
  const frontDoor = c.frontDoor ?? {};
  /** @type {LoopContractInputs} */
  const inputs = {
    channel: loop.channel,
    audienceSource: c.audienceSource,
    offerId: offer.id,
    frontDoorRoute: frontDoor.route,
    copyTemplateId: c.copyTemplateId ?? null,
    copyTemplateSlot: c.copyTemplateSlot ?? null,
  };
  if (c.unitEconomics) {
    inputs.unitEconomics = unitEconomicsForHash(c.unitEconomics);
  }
  if (
    c.referralCommission &&
    typeof c.referralCommission.revenueSharePercent === 'number' &&
    typeof c.referralCommission.durationMonths === 'number'
  ) {
    inputs.referralCommission = {
      revenueSharePercent: c.referralCommission.revenueSharePercent,
      durationMonths: c.referralCommission.durationMonths,
    };
  }
  if (loop.id === 'positioning-hero' && root) {
    const path = join(root, 'canon/positioning-variants.json');
    if (existsSync(path)) {
      inputs.positioningVariantsSha256 = createHash('sha256')
        .update(readFileSync(path, 'utf8'))
        .digest('hex');
    }
  }
  return loopVersionSha256(inputs);
}

function parseJsonl(path) {
  if (!existsSync(path))
    return { header: null, entries: [], parseErrors: [`${path} missing`] };
  const lines = readFileSync(path, 'utf8')
    .split('\n')
    .filter(l => l.trim());
  const parseErrors = [];
  const rows = [];
  lines.forEach((line, i) => {
    try {
      rows.push(JSON.parse(line));
    } catch {
      parseErrors.push(`${path}:${i + 1} is not valid JSON`);
    }
  });
  /** @type {GateRecordsHeader | null} */
  const header = rows[0] ?? null;
  /** @type {GateRecordRow[]} */
  const entries = rows.slice(1);
  return { header, entries, parseErrors };
}

export function loadGateRecords(root) {
  const { header, entries, parseErrors } = parseJsonl(
    join(root, GATE_RECORDS_PATH)
  );
  return {
    schema: header?.schema,
    neonReviewerModel: header?.neonReviewerModel ?? null,
    entries,
    parseErrors,
  };
}

/** @param {GrowthLoopEntry} loop */
export function validateLoopContract(loop, at) {
  const errors = [];
  const c = loop?.contract;
  if (!c || typeof c !== 'object') {
    errors.push(`${at}: contract is required`);
    return errors;
  }
  if (!nonEmpty(c.audienceSource))
    errors.push(`${at}: contract.audienceSource is required`);
  const offer = c.offer;
  if (!nonEmpty(offer?.id) || !nonEmpty(offer?.label)) {
    errors.push(`${at}: contract.offer needs id and label`);
  }
  const frontDoor = c.frontDoor;
  if (!nonEmpty(frontDoor?.route)) {
    errors.push(`${at}: contract.frontDoor.route is required`);
  }
  if (c.copyTemplateId !== null && c.copyTemplateId !== undefined) {
    if (typeof c.copyTemplateId !== 'string' || !ID_RE.test(c.copyTemplateId)) {
      errors.push(
        `${at}: contract.copyTemplateId must be null or kebab-case id`
      );
    }
  }
  if (c.copyTemplateSlot !== null && c.copyTemplateSlot !== undefined) {
    if (
      typeof c.copyTemplateSlot !== 'string' ||
      !ID_RE.test(c.copyTemplateSlot)
    ) {
      errors.push(
        `${at}: contract.copyTemplateSlot must be null or kebab-case id`
      );
    }
  }
  if (
    loop.outbound === true &&
    loop.status !== 'rejected' &&
    loop.status !== 'killed' &&
    !c.copyTemplateId &&
    !nonEmpty(c.copyTemplateSlot)
  ) {
    errors.push(
      `${at}: outbound loops need contract.copyTemplateId or copyTemplateSlot (Tim-approved copy pins the loop version)`
    );
  }
  errors.push(
    ...validateUnitEconomics(c.unitEconomics, `${at}:contract.unitEconomics`)
  );
  if (!nonEmpty(c.goldenPathTestId)) {
    errors.push(`${at}: contract.goldenPathTestId is required`);
  }
  if (!nonEmpty(c.briefPath) || !c.briefPath.startsWith('docs/growth/loops/')) {
    errors.push(`${at}: contract.briefPath must be under docs/growth/loops/`);
  }
  if (!Array.isArray(c.gates) || c.gates.length === 0) {
    errors.push(`${at}: contract.gates must be a non-empty array`);
  } else {
    for (const gate of c.gates) {
      if (!BLOCKING_AUTO_START_GATES.includes(gate)) {
        errors.push(`${at}: unknown gate ${gate}`);
      }
    }
    for (const required of ['yc_validation', 'neon_review']) {
      if (!c.gates.includes(required)) {
        errors.push(`${at}: contract.gates must include ${required}`);
      }
    }
    if (
      loop.outbound &&
      (loop.spendCapUsd > 0 || loop.outbound) &&
      !c.gates.includes('tim_approval')
    ) {
      errors.push(
        `${at}: outbound loops must list tim_approval in contract.gates`
      );
    }
  }
  if (!Array.isArray(c.expansion) || c.expansion.length === 0) {
    errors.push(`${at}: contract.expansion needs at least one step`);
  } else {
    for (const [j, step] of c.expansion.entries()) {
      if (typeof step.maxPerDay !== 'number' || step.maxPerDay < 0)
        errors.push(`${at}: expansion[${j}].maxPerDay must be >= 0`);
      if (typeof step.maxPerWeek !== 'number' || step.maxPerWeek < 0)
        errors.push(`${at}: expansion[${j}].maxPerWeek must be >= 0`);
    }
  }
  if (loop.id === 'artist-referral') {
    const rc = c.referralCommission;
    if (
      rc?.revenueSharePercent !== 50 ||
      rc?.durationMonths !== 24 ||
      rc?.perConversionCapUsd !== null
    ) {
      errors.push(
        `${at}: contract.referralCommission must be 50% for 24 months with no per-conversion USD cap`
      );
    }
    const metric = String(loop?.guardrail?.metric ?? '');
    if (!metric.includes('abuse') || loop?.guardrail?.threshold !== 0.02) {
      errors.push(
        `${at}: guardrail must be self-referral or duplicate referral abuse rate (0.02), not legacy USD commission cap`
      );
    }
  }
  return errors;
}

/**
 * @param {{
 *   schema?: string,
 *   neonReviewerModel?: string | null,
 *   entries?: GateRecordRow[],
 *   parseErrors?: string[],
 * }} registry
 * @param {{ entries?: GrowthLoopEntry[] }} loops
 */
export function validateGateRecords(registry, loops) {
  const errors = [...(registry?.parseErrors ?? [])];
  if (registry?.schema !== GATE_RECORDS_SCHEMA) {
    errors.push(`schema must be ${GATE_RECORDS_SCHEMA}`);
  }
  const neonReviewerModel = registry?.neonReviewerModel;
  if (!nonEmpty(neonReviewerModel)) {
    errors.push('gate-records header neonReviewerModel is required');
  }
  const loopById = new Map((loops?.entries ?? []).map(l => [l.id, l]));
  for (const [i, raw] of (registry?.entries ?? []).entries()) {
    /** @type {GateRecordRow} */
    const row = raw;
    const at = `gate-records[${i}]`;
    if (!loopById.has(row?.loopId))
      errors.push(`${at}: loopId ${row?.loopId} is not in the registry`);
    if (!SHA256_RE.test(String(row?.loopVersionSha256 ?? '')))
      errors.push(`${at}: loopVersionSha256 must be 64-char hex`);
    if (!RECORD_GATES.includes(row?.gate))
      errors.push(`${at}: gate must be ${RECORD_GATES.join('|')}`);
    if (!['pass', 'fail'].includes(row?.verdict))
      errors.push(`${at}: verdict must be pass|fail`);
    if (!nonEmpty(row?.at) || Number.isNaN(Date.parse(row.at)))
      errors.push(`${at}: at must be ISO datetime`);
    if (row?.gate === 'yc_validation') {
      if (!nonEmpty(row?.source))
        errors.push(`${at}: yc_validation needs source`);
      if (!nonEmpty(row?.rationale))
        errors.push(`${at}: yc_validation needs rationale`);
    }
    if (row?.gate === 'neon_review') {
      if (row?.reviewerModel !== neonReviewerModel)
        errors.push(
          `${at}: neon_review reviewerModel must be ${neonReviewerModel}`
        );
      if (!nonEmpty(row?.findings))
        errors.push(`${at}: neon_review needs findings`);
      if (row?.reviewOnly !== true)
        errors.push(`${at}: neon_review must set reviewOnly true`);
    }
    if (
      row?.verdict === 'pass' &&
      (row?.gate === 'yc_validation' || row?.gate === 'neon_review')
    ) {
      if (row?.unitEconomicsReviewed !== true) {
        errors.push(
          `${at}: ${row.gate} pass requires unitEconomicsReviewed true (YC/Neon must cover contract.unitEconomics and the brief Unit economics section)`
        );
      }
    }
    const loop = loopById.get(row?.loopId);
    if (loop && SHA256_RE.test(String(row?.loopVersionSha256 ?? ''))) {
      const expected = loopVersionSha256FromEntry(loop);
      if (row.loopVersionSha256 !== expected) {
        errors.push(
          `${at}: loopVersionSha256 does not match the current registry contract (${expected})`
        );
      }
    }
  }
  return errors;
}

/**
 * @param {GrowthLoopEntry} loop registry row
 * @param {{ entries?: GateRecordRow[] }} gateRecords
 * @param {{ outreachEnabled?: boolean, root?: string }} [options]
 */
export function evaluateAutoStartGates(loop, gateRecords, options = {}) {
  const version = loopVersionSha256FromEntry(loop, options.root ?? null);
  const gates = [];
  const contractGates = loop?.contract?.gates ?? [];

  const recordFor = gate =>
    (gateRecords?.entries ?? []).find(
      row =>
        row.loopId === loop.id &&
        row.loopVersionSha256 === version &&
        row.gate === gate
    );

  for (const gateId of contractGates) {
    if (gateId === 'yc_validation' || gateId === 'neon_review') {
      const row = recordFor(gateId);
      if (!row) {
        gates.push({
          id: gateId,
          status: 'red',
          reason: 'no recorded verdict for this loop version',
        });
      } else if (row.verdict !== 'pass') {
        gates.push({
          id: gateId,
          status: 'red',
          reason: `recorded verdict ${row.verdict}`,
        });
      } else {
        gates.push({ id: gateId, status: 'green', reason: 'pass recorded' });
      }
      continue;
    }
    if (gateId === 'tim_approval') {
      const ok =
        loop?.approval?.by === 'tim' && nonEmpty(loop?.approval?.at ?? '');
      gates.push({
        id: gateId,
        status: ok ? 'green' : 'red',
        reason: ok
          ? 'tim approval on loop row'
          : 'missing tim approval on loop row',
      });
      continue;
    }
    gates.push({
      id: gateId,
      status: 'red',
      reason: 'external gate not green in this evaluator slice',
    });
  }

  const outreachEnabled = options.outreachEnabled === true;
  const mayStart =
    outreachEnabled &&
    gates.length > 0 &&
    gates.every(g => g.status === 'green');

  return { loopId: loop.id, loopVersionSha256: version, mayStart, gates };
}

/**
 * Implementation may not start until unit economics is complete and YC + Neon
 * record pass for the current loop version (with unitEconomicsReviewed).
 *
 * @param {GrowthLoopEntry} loop
 * @param {{ entries?: GateRecordRow[] }} gateRecords
 * @param {string | null} [root]
 */
export function evaluateLoopImplementationReadiness(
  loop,
  gateRecords,
  root = null
) {
  const version = loopVersionSha256FromEntry(loop, root);
  /** @type {string[]} */
  const blockers = [];
  blockers.push(
    ...validateUnitEconomics(
      loop?.contract?.unitEconomics,
      `${loop.id}:contract.unitEconomics`
    )
  );
  const briefPath = loop?.contract?.briefPath;
  if (root && briefPath) {
    blockers.push(...validateBriefUnitEconomics(join(root, briefPath)));
  } else if (!briefPath) {
    blockers.push(
      `${loop.id}: contract.briefPath is required for implementation`
    );
  }
  const recordFor = gate =>
    (gateRecords?.entries ?? []).find(
      row =>
        row.loopId === loop.id &&
        row.loopVersionSha256 === version &&
        row.gate === gate &&
        row.verdict === 'pass' &&
        row.unitEconomicsReviewed === true
    );
  for (const gateId of IMPLEMENTATION_GATES) {
    if (!recordFor(gateId)) {
      blockers.push(
        `${loop.id}: implementation blocked until ${gateId} pass with unitEconomicsReviewed for loop version ${version}`
      );
    }
  }
  return {
    loopId: loop.id,
    loopVersionSha256: version,
    mayImplement: blockers.length === 0,
    blockers,
  };
}

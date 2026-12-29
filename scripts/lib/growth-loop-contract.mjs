/**
 * Growth-loop contract and auto-start gate records (JOV-18453).
 *
 * Loop version hash: channel + audience + offer + front door + copy template.
 * Gate records are append-only lines in canon/growth-loop-gate-records.jsonl.
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const GATE_RECORDS_SCHEMA = 'jovie-growth-loop-gate-records/v1';
export const GATE_RECORDS_PATH = 'canon/growth-loop-gate-records.jsonl';

export const NEON_REVIEWER_MODEL = 'gemini-4-neon';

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

/** @param {import('./growth-loop-contract.mjs').LoopContractInputs} inputs */
export function loopVersionSha256(inputs) {
  return createHash('sha256').update(canonical(inputs)).digest('hex');
}

/**
 * Digest inputs for the committed registry row.
 * @param {{ channel: string, contract: Record<string, unknown> }} loop
 */
export function loopVersionSha256FromEntry(loop) {
  const c = loop?.contract ?? {};
  const offer = c.offer ?? {};
  const frontDoor = c.frontDoor ?? {};
  return loopVersionSha256({
    channel: loop.channel,
    audienceSource: c.audienceSource,
    offerId: offer.id,
    frontDoorRoute: frontDoor.route,
    copyTemplateId: c.copyTemplateId ?? null,
  });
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
  return { header: rows[0] ?? null, entries: rows.slice(1), parseErrors };
}

export function loadGateRecords(root) {
  const { header, entries, parseErrors } = parseJsonl(
    join(root, GATE_RECORDS_PATH)
  );
  return { schema: header?.schema, entries, parseErrors };
}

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
  return errors;
}

export function validateGateRecords(registry, loops) {
  const errors = [...(registry?.parseErrors ?? [])];
  if (registry?.schema !== GATE_RECORDS_SCHEMA) {
    errors.push(`schema must be ${GATE_RECORDS_SCHEMA}`);
  }
  const loopById = new Map((loops?.entries ?? []).map(l => [l.id, l]));
  for (const [i, row] of (registry?.entries ?? []).entries()) {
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
      if (row?.reviewerModel !== NEON_REVIEWER_MODEL)
        errors.push(
          `${at}: neon_review reviewerModel must be ${NEON_REVIEWER_MODEL}`
        );
      if (!nonEmpty(row?.findings))
        errors.push(`${at}: neon_review needs findings`);
      if (row?.reviewOnly !== true)
        errors.push(`${at}: neon_review must set reviewOnly true`);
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
 * @param {Record<string, unknown>} loop registry row
 * @param {{ entries: unknown[] }} gateRecords
 * @param {{ outreachEnabled?: boolean }} [options]
 */
export function evaluateAutoStartGates(loop, gateRecords, options = {}) {
  const version = loopVersionSha256FromEntry(loop);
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

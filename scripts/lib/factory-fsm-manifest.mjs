/**
 * Deterministic factory FSM manifest (docs/factory/FACTORY_STATE_MACHINE.md).
 * Every registered stage must exist in docs/metrics/stage-manifest.json.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const FSM_SCHEMA = 'jovie-factory-fsm/v1';

const SHAPE_ERROR = 'fsm-manifest shape invalid';

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function stageKey(entityId, stageId) {
  return `${entityId}:${stageId}`;
}

export function parseFsmManifest(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(SHAPE_ERROR);
  }
  if (raw.schema !== FSM_SCHEMA) throw new Error(SHAPE_ERROR);
  if (!raw.entities || typeof raw.entities !== 'object') {
    throw new Error(SHAPE_ERROR);
  }
  return raw;
}

export function loadFsmManifest(repoRoot) {
  const path = resolve(repoRoot, 'scripts/factory/fsm-manifest.json');
  return parseFsmManifest(JSON.parse(readFileSync(path, 'utf8')));
}

export function loadStageManifest(repoRoot) {
  return JSON.parse(
    readFileSync(resolve(repoRoot, 'docs/metrics/stage-manifest.json'), 'utf8')
  );
}

/**
 * @param {ReturnType<typeof loadFsmManifest>} fsm
 * @param {ReturnType<typeof loadStageManifest>} stageManifest
 */
export function validateFsmAgainstStageManifest(fsm, stageManifest) {
  const errors = [];
  const entities = stageManifest?.entities ?? {};
  for (const [entityId, spec] of Object.entries(fsm.entities ?? {})) {
    if (!entities[entityId]) {
      errors.push(`fsm entity ${entityId} is missing from stage-manifest.json`);
      continue;
    }
    const registered = new Set(
      (entities[entityId].stages ?? []).map(row => row?.id).filter(Boolean)
    );
    for (const stage of spec.stages ?? []) {
      if (!stage?.id) {
        errors.push(`${entityId}: stage missing id`);
        continue;
      }
      if (!registered.has(stage.id)) {
        errors.push(
          `${stageKey(entityId, stage.id)} is not registered in stage-manifest.json`
        );
      }
      if (!nonEmptyString(stage.owner)) {
        errors.push(`${stageKey(entityId, stage.id)} missing owner`);
      }
      if (
        stage.maxDwellMinutes !== null &&
        (!Number.isFinite(stage.maxDwellMinutes) || stage.maxDwellMinutes < 0)
      ) {
        errors.push(
          `${stageKey(entityId, stage.id)} maxDwellMinutes must be null or a non-negative number`
        );
      }
    }
    const stageIds = new Set((spec.stages ?? []).map(row => row.id));
    for (const edge of spec.transitions ?? []) {
      if (!nonEmptyString(edge.from) || !nonEmptyString(edge.to)) {
        errors.push(`${entityId}: transition missing from/to`);
        continue;
      }
      if (!stageIds.has(edge.from) || !stageIds.has(edge.to)) {
        errors.push(
          `${entityId}: transition ${edge.from}→${edge.to} references unknown stage`
        );
      }
      if (!nonEmptyString(edge.mandatoryReceipt)) {
        errors.push(
          `${entityId}: transition ${edge.from}→${edge.to} missing mandatoryReceipt`
        );
      }
    }
  }
  return errors;
}

export function validateFsmStructure(fsm) {
  const errors = [];
  for (const [entityId, spec] of Object.entries(fsm.entities ?? {})) {
    if (!Array.isArray(spec.stages) || spec.stages.length === 0) {
      errors.push(`${entityId}: stages required`);
    }
    if (!Array.isArray(spec.transitions)) {
      errors.push(`${entityId}: transitions must be an array`);
    }
    const terminal = new Set(
      (spec.stages ?? []).filter(row => row.terminal).map(row => row.id)
    );
    const outgoing = new Map();
    for (const edge of spec.transitions ?? []) {
      if (!outgoing.has(edge.from)) outgoing.set(edge.from, []);
      outgoing.get(edge.from).push(edge.to);
    }
    for (const stage of spec.stages ?? []) {
      if (stage.terminal && outgoing.has(stage.id)) {
        errors.push(
          `${stageKey(entityId, stage.id)} is terminal but has outgoing transitions`
        );
      }
      if (
        !stage.terminal &&
        !terminal.has(stage.id) &&
        !outgoing.has(stage.id)
      ) {
        errors.push(
          `${stageKey(entityId, stage.id)} is non-terminal with no outgoing transitions`
        );
      }
    }
  }
  return errors;
}

export function checkFsmManifest(repoRoot) {
  const fsm = loadFsmManifest(repoRoot);
  const stageManifest = loadStageManifest(repoRoot);
  return [
    ...validateFsmStructure(fsm),
    ...validateFsmAgainstStageManifest(fsm, stageManifest),
  ];
}

/**
 * Optional JOVIE_WF_CONTRACT_PACK=1|2|3|4 filter for ci-fast-workflow-contract.
 * Unset → full suite (structural coverage / local). Set → complementary pack
 * so CONTROL_TEST_CONCURRENCY overlaps wf poles (JOV-16231).
 *
 * Hosted #27433: after golden-path peel, wf-pack-1 still ~30s and ended near
 * the control tail. Triple-split shrinks that second-wave wall without raising
 * concurrency (STOP +1 concurrency).
 *
 * Hosted #27449: after admission-disk bootstrap/merge peel, max wf pack still
 * ~22.8s and floored control (Ready 135s). Quad-split shrinks that second-wave
 * wall (JOV-16231; STOP +1 concurrency).
 *
 * Pack assignment is stable hash of the full title so it.each expansions and
 * cross-file define*() cases stay complementary without depending on
 * `vitest list` (which omits some helper-registered cases).
 */
import { beforeEach } from 'vitest';

export const WORKFLOW_CONTRACT_PACK_COUNT = 4;

/**
 * @typedef {{
 *   name?: string,
 *   type?: string,
 *   suite?: WorkflowContractTask | null,
 * }} WorkflowContractTask
 */

/** @param {string | undefined} value */
export function parseWorkflowContractPack(value) {
  if (value === undefined || value === '') return undefined;
  const index = Number(value);
  if (
    !Number.isSafeInteger(index) ||
    index < 1 ||
    index > WORKFLOW_CONTRACT_PACK_COUNT
  ) {
    throw new Error(
      `Invalid JOVIE_WF_CONTRACT_PACK: ${JSON.stringify(value)} (expected 1..${WORKFLOW_CONTRACT_PACK_COUNT})`
    );
  }
  return index;
}

/** @param {string} title */
export function workflowContractPackOf(title) {
  let hash = 0;
  for (let index = 0; index < title.length; index += 1) {
    hash = (Math.imul(31, hash) + title.charCodeAt(index)) | 0;
  }
  return ((hash >>> 0) % WORKFLOW_CONTRACT_PACK_COUNT) + 1;
}

/** @param {WorkflowContractTask} task */
export function workflowContractTaskTitle(task) {
  const parts = [];
  /** @type {WorkflowContractTask | null | undefined} */
  let current = task;
  while (current) {
    if (current.name && current.type !== 'suite' && current.type !== 'file') {
      parts.unshift(current.name);
    } else if (current.name && current.type === 'suite') {
      parts.unshift(current.name);
    } else if (current.name && !current.type) {
      parts.unshift(current.name);
    }
    current = current.suite ?? null;
  }
  // Vitest task trees vary; fall back to leaf name.
  return parts.length > 0 ? parts.join(' > ') : (task.name ?? '');
}

const activePack = parseWorkflowContractPack(
  process.env.JOVIE_WF_CONTRACT_PACK
);

if (activePack !== undefined) {
  beforeEach(context => {
    const title = workflowContractTaskTitle(context.task);
    if (workflowContractPackOf(title) !== activePack) {
      context.skip();
    }
  });
}

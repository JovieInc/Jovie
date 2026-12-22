import { findLinearLabelId } from './linear-issue-intake.mjs';

/** Lanes claim only this label, so a red signal must carry it to get worked. */
export const AGENT_READY_LABEL = 'agent-ready';

/**
 * Repairs for the automation that keeps the merge queue moving are claimed
 * before any other code (JOV-17305). On 2026-12-22 Main Red Eject's repair
 * (JOV-16268) sat in Todo behind 72 other remediation items while its crash
 * left a failing PR at the queue head for about two hours. `lane:speed` is
 * the lanes' existing claim-first label (scripts/lanes/work_lane.py):
 * admitted like Urgent, outside the code target, never displaced or demoted.
 */
export const CLAIM_FIRST_LABEL = 'lane:speed';
export const QUEUE_CRITICAL_FINGERPRINTS = new Set([
  'workflow-main-red-eject',
  'workflow-merge-queue-stall-guard',
  'workflow-merge-queue-ruleset-verify',
  'workflow-merge-queue-green-enroll',
]);

/**
 * Label ids a filed repair keeps: the lanes' ready label, plus the
 * claim-first label for queue-critical fingerprints. A missing label never
 * drops the P0 itself.
 * @param {{ fingerprint: string, apiKey?: string, fetchImpl?: typeof fetch }} args
 */
export async function repairLabelIds({ fingerprint, apiKey, fetchImpl }) {
  if (!apiKey) return [];
  const names = [AGENT_READY_LABEL];
  if (QUEUE_CRITICAL_FINGERPRINTS.has(fingerprint))
    names.push(CLAIM_FIRST_LABEL);
  const ids = [];
  for (const name of names) {
    const label = await findLinearLabelId({ name, apiKey, fetchImpl });
    if (label.ok && label.id) ids.push(label.id);
  }
  return ids;
}

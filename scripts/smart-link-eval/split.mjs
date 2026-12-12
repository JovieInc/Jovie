/**
 * Hidden check set for the smart link eval (JOV-16519).
 *
 * The overnight improvement loop scores itself on `dev` cases only. A fixed
 * fifth of the corpus, chosen by a hash of the case id, is `holdout`: the loop
 * never scores it, and CI reports it beside the full run, so a kept change has
 * to help tracks the loop never tuned against.
 */
import { createHash } from 'node:crypto';

export const HOLDOUT_SHARE = 0.2;

export function isHoldout(caseId) {
  const byte = createHash('sha256')
    .update(`smart-link-eval:holdout:${caseId}`)
    .digest()[0];
  return byte < Math.round(256 * HOLDOUT_SHARE);
}

/** `all` keeps every case; `dev` and `holdout` keep one side of the split. */
export function selectSplit(cases, split) {
  if (split === 'all') return cases;
  if (split !== 'dev' && split !== 'holdout') {
    throw new Error(`--split must be all, dev or holdout (got ${split})`);
  }
  const wantHoldout = split === 'holdout';
  return cases.filter(item => isHoldout(item.id) === wantHoldout);
}

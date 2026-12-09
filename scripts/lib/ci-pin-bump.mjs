/**
 * Company-guards pin bumps: bot opens `compounding/ci-pin-<sha>` PRs with the
 * `compounding` label. These must land before pin drift blocks the fleet.
 */

export const CI_PIN_HEAD_PREFIX = 'compounding/ci-pin-';
export const CI_PIN_TITLE_RE = /^chore\(ci\): bump company guards pin\b/i;

const FULL_SHA = /^[0-9a-f]{40}$/;

export function headRefName(pr) {
  return String(pr?.headRefName ?? pr?.head?.ref ?? '');
}

export function isCiPinBumpPr(pr) {
  const ref = headRefName(pr);
  if (ref.startsWith(CI_PIN_HEAD_PREFIX)) return true;
  const title = String(pr?.title ?? '');
  return CI_PIN_TITLE_RE.test(title);
}

/** Short or full hex suffix from `compounding/ci-pin-<sha>`. */
export function pinShaFromCiPinRef(ref) {
  const name = String(ref ?? '');
  if (!name.startsWith(CI_PIN_HEAD_PREFIX)) return null;
  const suffix = name.slice(CI_PIN_HEAD_PREFIX.length);
  if (!/^[0-9a-f]{7,40}$/.test(suffix)) return null;
  return suffix;
}

export function readCiRefFromGuardsYaml(text) {
  const match = String(text ?? '').match(/^# ci-ref: ([0-9a-f]{40})$/m);
  return match ? match[1] : null;
}

export function isSha(value) {
  return FULL_SHA.test(String(value ?? ''));
}

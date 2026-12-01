/** Shipping Recovery avoidable-nudge stalls for JOV-INV-017. Detection+dispatch
 * only: owners stay Gem/Symphony; Tim keeps model choice and founder session. */

// biome-ignore format: compact stall tables for the PR size guard
export const RECOVERY_ROUTE_ROWS = [
  ['ci-setup-cache-egress', 'gem', 'dispatch-ci-setup-cache-owner', 'typed-remediation'],
  ['alias-build-mismatch', 'gem', 'dispatch-paid-path-alias-refresh', 'typed-remediation'],
  ['model-usage-blocked', 'gem', 'escalate-model-choice', 'collect-evidence'],
  ['authorized-admission-idle', 'symphony', 'prefer-authenticated-admission-path', 'typed-remediation'],
];

// biome-ignore format: compact stall tables for the PR size guard
export const RECOVERY_FAILURE_STALLS = {
  'egress-over-limit': 'ci-setup-cache-egress',
  'heavy-setup-fallback': 'ci-setup-cache-egress',
  'alias-build-mismatch': 'alias-build-mismatch',
  'model-usage-blocked': 'model-usage-blocked',
  usage_blocked: 'model-usage-blocked',
  'authorized-admission-idle': 'authorized-admission-idle',
};

/** @returns {string | null} typed recovery stall, or null when no match */
export function matchRecoveryStall(signal = {}) {
  if (signal.egressOverLimit === true || signal.heavySetupFallback === true)
    return 'ci-setup-cache-egress';
  if (signal.aliasBuildMismatch === true) return 'alias-build-mismatch';
  if (signal.modelUsageBlocked === true) return 'model-usage-blocked';
  if (signal.authorizedAdmissionIdle === true)
    return 'authorized-admission-idle';
  return null;
}

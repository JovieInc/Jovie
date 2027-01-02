export interface QuarantineSlaEntry {
  readonly path: string;
  readonly expiresAt: string;
  readonly fixIssueUrl: string;
}

/** JOV-18684: expired auto-quarantines block CI until fixed and removed or unquarantined. */
export function expiredQuarantineViolations(
  entries: readonly QuarantineSlaEntry[],
  now: Date = new Date()
): readonly string[] {
  const nowMs = now.getTime();
  return entries
    .filter(entry => Date.parse(entry.expiresAt) < nowMs)
    .map(
      entry =>
        `${entry.path} (expired ${entry.expiresAt}; fix or remove — ${entry.fixIssueUrl})`
    );
}

export function formatQuarantineSlaFailureMessage(
  violations: readonly string[]
): string {
  if (violations.length === 0) return '';
  return [
    'Quarantine 24h SLA violated: expired entries must be fixed and unquarantined or deleted (JOV-18684).',
    ...violations,
  ].join('\n');
}

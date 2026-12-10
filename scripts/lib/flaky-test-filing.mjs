import { createHash } from 'node:crypto';

export const FLAKY_FILING_FINGERPRINT = 'remediation:flaky-test-filing';
export function planFlakyTestFiling({
  ratchetFailed,
  flakyCount = '0',
  runUrl = '',
}) {
  if (ratchetFailed !== true) return null;
  const fingerprint = FLAKY_FILING_FINGERPRINT;
  return {
    fingerprint,
    title: `Flaky-test ratchet is red (${fingerprint})`,
    description: [
      'Workflow test-flakiness-report.yml. Current issue JOV-6507.',
      runUrl ? `Run: ${runUrl}` : null,
      `Ratchet failed with ${flakyCount} flaky test(s).`,
      'Filed through the remediation label. GitHub issue steps stay retired.',
      'Reopens while the ratchet is red.',
      `Fingerprint: \`${fingerprint}\``,
    ]
      .filter(Boolean)
      .join('\n'),
    priority: 2,
    createStateName: 'Todo',
    reopenTerminal: true,
  };
}

export function planWorkflowRerunFiling(rows, repository) {
  if (!Array.isArray(rows) || !/^[\w.-]+\/[\w.-]+$/.test(repository ?? '')) {
    throw new Error('Invalid workflow rerun evidence');
  }
  const plans = new Map();
  for (const { job, step, runId, failedAttempt, passedAttempt } of rows) {
    if (
      typeof job !== 'string' ||
      !job.trim() ||
      typeof step !== 'string' ||
      !step.trim() ||
      ![runId, failedAttempt, passedAttempt].every(
        value => Number.isSafeInteger(value) && value > 0
      ) ||
      failedAttempt >= passedAttempt
    ) {
      throw new Error('Invalid workflow rerun observation');
    }
    const hash = createHash('sha256')
      .update(JSON.stringify([repository.toLowerCase(), job, step]))
      .digest('hex')
      .slice(0, 16);
    const fingerprint = `deflake:ci-step:${hash}`;
    const evidenceMarker = `ci-step-recovery:${hash}:${runId}:${passedAttempt}`;
    const runUrl = `https://github.com/${repository}/actions/runs/${runId}/attempts`;
    plans.set(evidenceMarker, {
      fingerprint,
      title: `Flaky main CI test step (${fingerprint})`,
      description: [
        `Main CI job **${job}**, step **${step}**, failed on attempt ${failedAttempt} and passed on attempt ${passedAttempt} of the same workflow run.`,
        `Evidence: [failed attempt](${runUrl}/${failedAttempt}) → [passed attempt](${runUrl}/${passedAttempt}).`,
        'This is step-level evidence, not attribution to an individual test or authority to quarantine it.',
        '## Acceptance criteria',
        'Isolate the failing test or harness condition using the attempt logs, fix the cause, and verify the affected lane passes without a rerun.',
        `<!-- ${evidenceMarker} -->`,
      ].join('\n\n'),
      priority: 2,
      createStateName: 'Todo',
      preserveExisting: true,
      evidenceMarker,
    });
  }
  return [...plans.values()];
}

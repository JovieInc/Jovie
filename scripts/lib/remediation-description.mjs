import { remediationKey } from './linear-issue-intake.mjs';

/**
 * What the lane that picks a remediation issue must ship. Tim's rule: nothing
 * fails without a repair or a success, so fixing one red run is not done. The
 * failure mode gets an automatic repair, proven by a test that induces it.
 */
const REMEDIATION_DONE_MEANS = Object.freeze([
  '## Done means',
  '- This failure repairs itself next time: an automatic check plus repair, not only a fix for this run.',
  '- A test induces this failure and shows the repair runs. It fails without the repair and passes with it.',
  '- If no repair is possible without new spend or credentials, say so in one line here and stop.',
]);

/** The resolver parses the Source-workflow, red-binding and Label lines, so Done means comes last. */
export function describeRemediation({ fingerprint, source, runUrl, detail }) {
  return [
    `Source-workflow: ${source}`,
    '',
    '## Evidence',
    detail?.trim() || 'Red run. See the linked workflow for logs.',
    '',
    '## Run',
    runUrl || '(run url unavailable)',
    '',
    `Label: ${remediationKey(fingerprint)}`,
    '',
    ...REMEDIATION_DONE_MEANS,
  ].join('\n');
}

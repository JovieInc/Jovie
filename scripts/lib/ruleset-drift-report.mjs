import { appendFileSync } from 'node:fs';

const escapeAnnotationMessage = text =>
  String(text ?? '')
    .replaceAll('%', '%25')
    .replaceAll('\r', '%0D')
    .replaceAll('\n', '%0A');
const escapeAnnotationProperty = text =>
  escapeAnnotationMessage(text).replaceAll(':', '%3A').replaceAll(',', '%2C');

export const RULESET_DRIFT_TITLE = 'Merge queue ruleset drift';

/**
 * Turn live-ruleset validation errors into one GitHub error annotation each,
 * plus a step-summary block. Plain stdout lines leave the failed job without an
 * annotation, so failure intake files it as "unknown-job" (JOV-17242).
 *
 * @param {string[]} errors
 * @param {{ rulesetId: number | string }} context
 */
export function formatRulesetDriftReport(errors, { rulesetId }) {
  const title = escapeAnnotationProperty(RULESET_DRIFT_TITLE);
  const annotations = errors.map(
    error => `::error title=${title}::${escapeAnnotationMessage(error)}`
  );
  const summary = [
    `## ${RULESET_DRIFT_TITLE}`,
    '',
    `Live ruleset \`${rulesetId}\` differs from \`.github/rulesets/branch-protection.yml\`:`,
    '',
    ...errors.map(error => `- ${error}`),
    '',
    'Restore one side so live equals the lock, and add a row to the tuning log in `.github/MERGE_QUEUE.md`.',
    '',
  ].join('\n');
  return { annotations, summary };
}

/**
 * @param {string[]} errors
 * @param {{
 *   rulesetId: number | string,
 *   env?: NodeJS.ProcessEnv,
 *   log?: (line: string) => void,
 *   append?: (path: string, text: string) => void,
 * }} options
 */
export function reportRulesetDrift(
  errors,
  { rulesetId, env = process.env, log = console.log, append = appendFileSync }
) {
  if (env.GITHUB_ACTIONS !== 'true' || errors.length === 0) return false;
  const { annotations, summary } = formatRulesetDriftReport(errors, {
    rulesetId,
  });
  for (const line of annotations) log(line);
  if (env.GITHUB_STEP_SUMMARY) append(env.GITHUB_STEP_SUMMARY, summary);
  return true;
}

// Count failing runs of a workflow created after the fix merged. One REST
// read per measurement: total_count from the runs listing, never the rows.
// api-budget: github-actions-token 24/hr - shipping-slo daily measure, one workflow-runs listing per due failure metric
import { runGh } from '../../../packages/api-client/gh.ts';

/**
 * @param {{ workflow: string, repo?: string, since?: string }} spec
 * @param {{ runGh?: typeof runGh, env?: NodeJS.ProcessEnv }} [opts]
 * @returns {Promise<{ value: number, evidence: string }>}
 */
export async function measureWorkflowFailures(spec, opts = {}) {
  const gh = opts.runGh ?? runGh;
  const env = opts.env ?? process.env;
  const repo = spec.repo ?? 'JovieInc/Jovie';
  if (!env.GH_TOKEN && !env.GITHUB_TOKEN && !env.GH_ENTERPRISE_TOKEN)
    throw new Error(
      'gh-workflow-failures: gh is not authenticated (set GH_TOKEN)'
    );
  if (!spec.since)
    throw new Error(
      'gh-workflow-failures: no merge date to count failures after'
    );
  const path = `repos/${repo}/actions/workflows/${spec.workflow}/runs?status=failure&created=%3E%3D${spec.since}&per_page=1`;
  const result = await gh(['api', path], { env, priority: 'default' });
  if (result.code !== 0) {
    const stderr = result.stderr.trim();
    if (/HTTP 40[13]|not logged in|GH_TOKEN|authentication/i.test(stderr))
      throw new Error(
        'gh-workflow-failures: gh is not authenticated (set GH_TOKEN)'
      );
    throw new Error(`gh-workflow-failures: GitHub read failed: ${stderr}`);
  }
  const body = JSON.parse(result.stdout);
  const value = body?.total_count;
  if (!Number.isInteger(value))
    throw new Error(
      `gh-workflow-failures: ${path}: total_count is not an integer`
    );
  return {
    value,
    evidence: `actions runs listing ${path} total_count=${value}`,
  };
}

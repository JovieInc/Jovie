import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

/** @typedef {{
 *   id?: string,
 *   uses?: string,
 *   with?: { ref?: string, name?: string },
 *   run?: string,
 *   env?: Record<string, string>,
 * }} WorkflowStep */
/** @typedef {{
 *   env: Record<string, string>,
 *   environment: string,
 *   if: string,
 *   needs: string[],
 *   steps: WorkflowStep[],
 * }} WorkflowJob */

const workflow = /** @type {{ jobs: Record<string, WorkflowJob> }} */ (
  load(
    readFileSync(
      resolve(
        import.meta.dirname,
        '../../../.github/workflows/postdeploy-probes.yml'
      ),
      'utf8'
    )
  )
);

describe('independent same-build Preview certification', () => {
  it('collects the real journey even if production authentication fails', () => {
    const job = workflow.jobs['preview-certification'];
    expect(job).toBeDefined();
    expect(job.needs).toEqual(['resolve-target']);
    expect(job.if).not.toContain('auth-smoke');
    expect(job.steps[0].with.ref).toBe('${{ github.sha }}');
    const walk = job.steps.find(step => step.id === 'preview-journey');
    expect(walk.run).toContain('tests/e2e/golden-path.spec.ts');
    expect(walk.run).toContain('--retries=0');
    expect(walk.run).not.toContain('E2E_USE_TEST_AUTH_BYPASS=1');
    expect(walk.env.EXPECTED_COMMIT_SHA).toBe(
      '${{ needs.resolve-target.outputs.commit_sha }}'
    );
    expect(walk.env.PROD_CERT_DEPLOYMENT_ID).toBe(
      '${{ steps.preview-target.outputs.deployment_id }}'
    );
    expect(job.environment).toBe('Preview – jovie');
    expect(walk.env.EXPECTED_VERCEL_ENVIRONMENT).toBe('preview');
    expect(walk.env.STRIPE_TEST_ACCOUNT_ID).toBe('acct_1T1DV0ASl9B9udHv');
    expect(walk.env.STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY).toBe(
      'price_1USkjzASl9B9udHvEYkZLYZp'
    );
    expect(walk.env.PLAYWRIGHT_ARTIFACT_ALLOW_MARKDOWN).toBe('true');
    expect(job.env.PLAYWRIGHT_ARTIFACT_ALLOW_MARKDOWN).toBeUndefined();
  });

  it('records actual harness identity independently of the release app SHA', () => {
    for (const name of ['auth-smoke', 'preview-certification']) {
      const identity = workflow.jobs[name]?.steps.find(
        step => step.id === 'harness-identity'
      );
      expect(identity?.run).toContain('git rev-parse HEAD');
      expect(identity?.run).toContain('PROD_CERT_HARNESS_SHA=');
    }
    const smoke = workflow.jobs['auth-smoke'].steps.find(
      step => step.id === 'auth-result'
    );
    expect(smoke.env.PROD_CERT_DEPLOYMENT_ID).toBe(
      '${{ needs.resolve-target.outputs.deployment_id }}'
    );
  });

  it('merges both artifacts without making the certificate depend on either job passing', () => {
    const cert = workflow.jobs['golden-path-cert'];
    expect(cert.needs).toContain('preview-certification');
    expect(cert.if).not.toContain(
      "needs.preview-certification.result == 'success'"
    );
    expect(workflow.jobs['golden-path-served'].needs).toContain(
      'preview-certification'
    );
    const downloads = cert.steps.filter(step =>
      step.uses?.startsWith('actions/download-artifact@')
    );
    expect(downloads.map(step => step.with.name)).toContain(
      'prod-cert-preview-steps-${{ github.run_id }}'
    );
    const collect = cert.steps.find(step => step.id === 'certify');
    expect(collect.run).toContain('prod-cert-preview-steps.jsonl');
  });
});

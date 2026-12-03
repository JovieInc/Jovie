import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { checkEnvironments } from '../prod-cert-evidence.mjs';
import { CONE_CASE_PRODUCERS } from '../prod-cone-cases.mjs';

const root = resolve(import.meta.dirname, '../../..');

/** @typedef {{
 *   id?: string,
 *   name?: string,
 *   uses?: string,
 *   if?: string,
 *   with?: {
 *     ref?: string, name?: string, path?: string,
 *     'retention-days'?: number, 'allow-markdown'?: string,
 *   },
 *   run?: string,
 *   env?: Record<string, string>,
 * }} WorkflowStep */
/** @typedef {{
 *   env?: Record<string, string>,
 *   environment?: string,
 *   if: string,
 *   needs: string[],
 *   concurrency?: {
 *     group?: string,
 *     queue?: string,
 *     'cancel-in-progress'?: boolean,
 *   },
 *   outputs?: Record<string, string>,
 *   steps: WorkflowStep[],
 * }} WorkflowJob */
const workflow = /** @type {{ jobs: Record<string, WorkflowJob> }} */ (
  load(
    readFileSync(
      resolve(root, '.github/workflows/postdeploy-probes.yml'),
      'utf8'
    )
  )
);

describe('independent same-build Preview certification', () => {
  it('collects the real journey even if production authentication fails', () => {
    const job = workflow.jobs['preview-certification'];
    expect(job).toBeDefined();
    const controls = workflow.jobs['preview-certification-controls'];
    expect(job.needs).toEqual([
      'resolve-target',
      'preview-certification-target',
      'bind-staging-alias-for-checkout',
    ]);
    expect(controls.needs).toEqual(job.needs);
    expect(controls.if).toBe(job.if);
    expect(job.if).toContain(
      "needs.bind-staging-alias-for-checkout.result == 'success'"
    );
    const bind = workflow.jobs['bind-staging-alias-for-checkout'];
    expect(bind).toBeDefined();
    expect(bind.needs).toEqual([
      'resolve-target',
      'preview-certification-target',
    ]);
    expect(bind.concurrency).toEqual({
      group: 'staging-alias-bind',
      queue: 'max',
      'cancel-in-progress': false,
    });
    // Repo VERCEL_* only — do not share Preview – jovie with claim dogfood.
    // Tip safety is floor+SHA/dpl proof, not staging-mutation FIFO with SC.
    expect(bind.environment).toBeUndefined();
    const alias = bind.steps.find(
      step =>
        step.name === 'Alias verified same-build Preview and prove build-info'
    );
    expect(alias?.run).toContain('bind-staging-alias-for-cert.mjs');
    expect(alias?.env.EXPECTED_DEPLOYMENT_ID).toBe(
      '${{ needs.preview-certification-target.outputs.deployment_id }}'
    );
    expect(alias?.env.DEPLOYMENT_URL).toBe(
      '${{ needs.preview-certification-target.outputs.origin }}'
    );
    expect(alias?.env.VERCEL_TOKEN).toBe('${{ secrets.VERCEL_TOKEN }}');
    expect(alias?.env.VERCEL_ORG_ID).toBe('${{ secrets.VERCEL_ORG_ID }}');
    expect(alias?.env.VERCEL_PROJECT_ID).toBe(
      '${{ secrets.VERCEL_PROJECT_ID }}'
    );
    expect(job.env.GOLDEN_PATH_CHECKOUT_TRACK).toBe('paid');
    expect(controls.env.GOLDEN_PATH_CHECKOUT_TRACK).toBe('controls');
    expect(controls.steps).toEqual(job.steps);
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
      '${{ needs.preview-certification-target.outputs.deployment_id }}'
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
    for (const name of [
      'auth-smoke',
      'preview-certification',
      'preview-certification-controls',
    ]) {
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

  it('checks existing TEST endpoint custody immediately before payment and still requires actual provider delivery', () => {
    const paid = readFileSync(
      resolve(root, 'apps/web/tests/e2e/helpers/golden-path-paid-checkout.ts'),
      'utf8'
    );
    const checkout = readFileSync(
      resolve(
        root,
        'apps/web/tests/e2e/helpers/golden-path-checkout-fixture.ts'
      ),
      'utf8'
    );
    const routeCheck = readFileSync(
      resolve(root, 'apps/web/tests/e2e/helpers/stripe-provider-route.ts'),
      'utf8'
    );
    const webhook = readFileSync(
      resolve(root, 'apps/web/app/api/stripe/webhooks/route.ts'),
      'utf8'
    );
    const buildInfo = readFileSync(
      resolve(root, 'apps/web/app/api/health/build-info/route.ts'),
      'utf8'
    );
    const walk = workflow.jobs['preview-certification'].steps.find(
      step => step.id === 'preview-journey'
    );
    expect(walk.env.STRIPE_SECRET_KEY).toBe('${{ secrets.STRIPE_SECRET_KEY }}');
    expect(walk.env.EXPECTED_VERCEL_ENVIRONMENT).toBe('preview');
    expect(checkout).toContain('await getRequiredStripeTestContext()');
    const testContext = paid.indexOf('await prepareCertifiedCheckout(context)');
    const preflight = paid.indexOf('await assertStripeProviderRoute({');
    const payment = paid.indexOf(
      'await completeCardPayment(page, TEST_CARD_SUCCESS)'
    );
    const original = paid.indexOf('await readOriginalCheckoutProof(', payment);
    const grant = paid.indexOf('assertOriginalCheckoutGrant(', original);
    const replay = paid.indexOf('await postStripeWebhook(page, replay)', grant);
    expect(testContext).toBeGreaterThan(-1);
    expect(preflight).toBeGreaterThan(testContext);
    expect(payment).toBeGreaterThan(preflight);
    expect(original).toBeGreaterThan(payment);
    expect(grant).toBeGreaterThan(original);
    expect(replay).toBeGreaterThan(grant);
    expect(paid.slice(preflight, payment)).toContain(
      'appSha: process.env.EXPECTED_COMMIT_SHA'
    );
    expect(paid.slice(preflight, payment)).toContain(
      'deploymentId: process.env.PROD_CERT_DEPLOYMENT_ID'
    );
    expect(paid).not.toMatch(
      /TEST_CARD_DECLINE|expectFreeTasksGate|cone-checkout-cancel-truthful/
    );
    expect(routeCheck).toContain("const WEBHOOK_PATH = '/api/stripe/webhooks'");
    expect(webhook).toContain('export async function POST(');
    expect(routeCheck).toContain('/api/health/build-info');
    for (const field of ['commitSha', 'deploymentId', 'environment']) {
      expect(buildInfo).toContain(`${field}: build.${field}`);
    }
    expect(routeCheck).toContain('webhookEndpoints.list(');
    expect(routeCheck).not.toMatch(
      /webhookEndpoints\.(?:create|update|del)\(/u
    );
    expect(routeCheck).not.toContain('STRIPE_WEBHOOK_SECRET');
    expect(routeCheck).not.toContain('generateTestHeaderString');
  });

  it('maps checkout outcome coverage to the actual post-deploy Preview producer', () => {
    const outcomes = JSON.parse(
      readFileSync(resolve(root, 'docs/product/outcome-coverage.json'), 'utf8')
    );
    const checkout = outcomes.actions.find(
      action => action.id === 'claim-checkout'
    );
    expect(checkout.checks).toEqual([
      {
        file: 'apps/web/tests/e2e/golden-path.spec.ts',
        test: 'completes one identity from provider recovery through revoked return',
        runs: 'prod-postdeploy',
      },
    ]);
    const walk = workflow.jobs['preview-certification'].steps.find(
      step => step.id === 'preview-journey'
    );
    expect(walk.run).toContain(
      checkout.checks[0].file.replace('apps/web/', '')
    );
    expect(walk.env.GOLDEN_PATH_PREVIEW_CERTIFICATION).toBe('1');
    expect(walk.env.EXPECTED_VERCEL_ENVIRONMENT).toBe('preview');
  });

  it('keeps production smoke from emitting the canonical Preview case IDs', () => {
    const previewIds = Object.values(CONE_CASE_PRODUCERS)
      .filter(
        producer =>
          producer.checkId.startsWith('cone-') &&
          checkEnvironments(producer.surface, producer.checkId).includes(
            'preview'
          )
      )
      .map(producer => producer.checkId);
    const producers = [
      'golden-path-cone',
      'golden-path-paid-checkout',
      'golden-path-checkout-controls',
    ].map(name =>
      readFileSync(
        resolve(root, `apps/web/tests/e2e/helpers/${name}.ts`),
        'utf8'
      )
    );
    const declared = producers.map(
      source =>
        new Set(
          [...source.matchAll(/'(cone-[a-z-]+)'/gu)].map(match => match[1])
        )
    );
    expect(declared.flatMap(ids => [...ids]).sort()).toEqual(
      [...previewIds].sort()
    );
    expect([...declared[0]].filter(id => declared[1].has(id))).toEqual([]);
    const smoke = workflow.jobs['auth-smoke'].steps.find(
      step => step.id === 'auth-result'
    );
    expect(smoke.run).not.toContain('golden-path.spec.ts');
    expect(smoke.run).not.toContain('canary.spec.ts');
    for (const spec of ['smoke-prod-auth', 'prod-cert-start-chat']) {
      expect(smoke.run).toContain(`tests/e2e/${spec}.spec.ts`);
      const source = readFileSync(
        resolve(root, `apps/web/tests/e2e/${spec}.spec.ts`),
        'utf8'
      );
      for (const id of previewIds) expect(source).not.toContain(id);
      expect(source).not.toMatch(
        /from ['"].*golden-path-(?:cone|paid-checkout)['"]/u
      );
    }
  });

  it('merges partial artifacts and qualifies Preview proof using producer integrity', () => {
    const cert = workflow.jobs['golden-path-cert'];
    expect(cert.needs).toContain('preview-certification');
    expect(cert.needs).toContain('preview-certification-controls');
    expect(cert.needs).toContain('preview-certification-target');
    expect(cert.if).not.toContain(
      "needs.preview-certification.result == 'success'"
    );
    expect(workflow.jobs['golden-path-served'].needs).toContain(
      'preview-certification'
    );
    expect(workflow.jobs['golden-path-served'].needs).toContain(
      'preview-certification-controls'
    );
    const downloads = cert.steps.filter(step =>
      step.uses?.startsWith('actions/download-artifact@')
    );
    expect(downloads.map(step => step.with.name)).toEqual(
      expect.arrayContaining([
        'prod-cert-preview-steps-${{ github.run_id }}-paid',
        'prod-cert-preview-steps-${{ github.run_id }}-controls',
      ])
    );
    const collect = cert.steps.find(step => step.id === 'certify');
    expect(collect.run).toContain('prod-cert-preview-steps.jsonl');
    // Integrity (recorded steps after a completed journey) qualifies observed
    // passes; the GitHub job result still fails on product/provider errors.
    expect(collect.env.PROD_CERT_PREVIEW_JOB_STATUS).toBe(
      '${{ needs.preview-certification.outputs.producer_integrity || needs.preview-certification.result }}'
    );
    expect(collect.env.PROD_CERT_PREVIEW_CONTROLS_JOB_STATUS).toBe(
      '${{ needs.preview-certification-controls.outputs.producer_integrity || needs.preview-certification-controls.result }}'
    );
    for (const name of [
      'preview-certification',
      'preview-certification-controls',
    ]) {
      const job = workflow.jobs[name];
      expect(job.outputs.producer_integrity).toBe(
        '${{ steps.producer-integrity.outputs.status }}'
      );
      const integrity = job.steps.find(
        step => step.id === 'producer-integrity'
      );
      expect(integrity.if).toBe('${{ always() }}');
      expect(integrity.env.JOURNEY_OUTCOME).toBe(
        '${{ steps.preview-journey.outcome }}'
      );
      expect(integrity.run).toContain('status=success');
      expect(integrity.run).toContain('PROD_CERT_STEPS_FILE');
    }
    const runner = readFileSync(resolve(root, 'scripts/prod-cert.mjs'), 'utf8');
    expect(runner).toContain('collectCertificationSteps(');
    expect(runner).toContain("loadCertSteps(values['preview-controls-steps'])");
  });

  it('retains guarded original-payment evidence after both success and failure', () => {
    const upload = workflow.jobs['preview-certification'].steps.find(
      step => step.uses === './.github/actions/upload-safe-playwright-artifact'
    );
    expect(upload.if).toBe(
      "${{ always() && hashFiles('apps/web/test-results/**') != '' }}"
    );
    expect(upload.with.path).toBe('apps/web/test-results/');
    expect(upload.with['retention-days']).toBe(3);
    expect(upload.with['allow-markdown']).toBe('true');
    const paid = readFileSync(
      resolve(root, 'apps/web/tests/e2e/helpers/golden-path-paid-checkout.ts'),
      'utf8'
    );
    expect(paid).toContain("test.info().attach('stripe-provider-route.json'");
    expect(paid).toContain(
      "test.info().attach('original-checkout-provider-proof.json'"
    );
  });
});

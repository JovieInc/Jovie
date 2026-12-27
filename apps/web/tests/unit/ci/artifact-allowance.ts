import { join } from 'node:path';
import { load as parseYaml } from 'js-yaml';
import { readCiWorkflowShellSource } from '../../../../../scripts/lib/__tests__/ci-workflow-shell-source.mjs';

// Reviewed image/Markdown allowances; any flag except explicit false can opt in.
export const allowanceEnabled = (value: unknown) =>
  value !== undefined &&
  value !== false &&
  !['', 'false'].includes(String(value));

export const producerStageRequired = [
  'payment-recovery-proof.yml:recovery',
  'staging-release-pictures.yml:pictures',
  ...'ci-fast-remaining-shards ci-visual-snapshot-homepage ci-visual-marketing-dom ci-visual-marketing-routes ci-build-layout ci-storybook-surfaces ci-layout-guard ci-mobile-overflow ci-lighthouse-pr ci-lighthouse-dashboard-pr ci-a11y ci-a11y-authed ci-e2e-smoke ci-profile-viewport-sweep ci-admin-smoke ci-e2e-tests ci-smoke-required'
    .split(' ')
    .map(job => `ci.yml:${job}`),
  'design-match.yml:homepage-snapshot',
  'e2e-full-matrix.yml:e2e-full-matrix',
  'golden-path.yml:ci-golden-path',
  'golden-path.yml:live-artist-probes',
  'nightly-tests.yml:e2e-tests',
  'nightly-testing-agent.yml:deterministic',
  'nightly-testing-agent.yml:report',
  'postdeploy-probes.yml:auth-smoke',
  'staging-checkout-certification.yml:preview-certification',
  'staging-checkout-certification.yml:preview-certification-controls',
  'production-controller.yml:ci-post-deploy-auth-smoke',
  'production-release.yml:alias-staging',
  'production-release.yml:production-oauth-gate',
  'synthetic-monitoring.yml:synthetic-test',
  'visual-regression.yml:visual-regression',
];

// The review applies only to four fixed local renders. Any broader source,
// trigger or destination requires another review.
export function paymentPictures(root: string, safeUpload: string) {
  const workflow = parseYaml(
    readCiWorkflowShellSource(join(root, 'payment-recovery-proof.yml'))
  ) as {
    on?: Record<string, unknown>;
    jobs?: {
      recovery?: {
        if?: string;
        environment?: string;
        env?: Record<string, string>;
        steps?: {
          uses?: string;
          run?: string;
          with?: Record<string, string>;
        }[];
      };
    };
  };
  const job = workflow.jobs?.recovery;
  const steps = job?.steps ?? [];
  const uploads = steps.filter(step => step.uses?.includes('upload'));
  const producer = steps.find(step =>
    step.run?.includes('payment-recovery.test.ts')
  );
  if (
    Object.keys(workflow.on ?? {}).join() !== 'workflow_dispatch' ||
    workflow.on?.workflow_dispatch !== null ||
    job?.environment !== 'Preview – jovie' ||
    job.if !==
      "${{ github.repository == 'JovieInc/Jovie' && github.ref == 'refs/heads/main' && github.run_attempt == 1 }}" ||
    job.env?.PLAYWRIGHT_ARTIFACT_REQUIRE_PRODUCER_STAGE !== 'true' ||
    job.env.PLAYWRIGHT_ARTIFACT_PATHS !==
      'apps/web/test-results/payment-recovery/{cancel-390,cancel-1440,refund-390,refund-1440}.png' ||
    uploads.length !== 1 ||
    uploads[0]?.uses !== safeUpload ||
    uploads[0].with?.path !== '${{ env.PLAYWRIGHT_ARTIFACT_PATHS }}' ||
    !producer?.run?.includes(
      'node .github/scripts/guard-playwright-artifacts.mjs --run --'
    ) ||
    !producer.run.includes('if [[ "$STRIPE_SECRET_KEY" != sk_test_?* ]]')
  ) {
    throw new Error(
      'Payment proof image policy changed. Review the producer and paths.'
    );
  }
  return 'payment-recovery-proof.yml:recovery';
}

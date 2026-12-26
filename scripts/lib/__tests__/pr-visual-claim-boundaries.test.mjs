import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { assertWaitlistCapture } from '../../../.github/scripts/pr-visual-waitlist-capture.mjs';

test('private launch claim inputs route to the actual artist-confirmation story', () => {
  const inputs = [
    'apps/web/lib/claim/finalize.ts',
    'apps/web/lib/synthetic/private-launch-fixture.ts',
    'apps/web/lib/synthetic/prodcert-identities.ts',
  ];
  const operator =
    'apps/web/lib/synthetic/provision-private-launch-fixture.server.ts';
  const route =
    '/iframe.html?id=features-dashboard-onboarding-onboardingv2steps--artist-confirm&viewMode=story';

  for (const file of [
    ...inputs,
    // A rename leaves this legacy path in the diff as a deletion.
    'apps/web/lib/synthetic/private-launch-fixture.mts',
  ]) {
    const plan = routeChangedFiles([file]);
    assert.equal(plan.shouldReview, true, file);
    assert.deepEqual(plan.routes, [route], file);
    assert.equal(plan.missingCoverage, undefined, file);
  }
  assert.deepEqual(
    routeChangedFiles([...inputs, operator]),
    routeChangedFiles(inputs)
  );
  assert.equal(routeChangedFiles([operator]).shouldReview, false);

  const unknown = 'apps/web/lib/synthetic/private-launch-presentation.ts';
  assert.deepEqual(routeChangedFiles([operator, unknown]).missingCoverage, [
    { file: unknown, reason: 'unsupported-surface' },
  ]);
});

test('late admission is non-rendering without exempting neighboring UI', () => {
  const files = [
    'apps/web/app/api/mobile/v1/profile/complete/route.ts',
    'apps/web/app/onboarding/actions/activate-trial.ts',
    'apps/web/app/api/onboarding/claim/route.ts',
    'apps/web/lib/onboarding/finished-interview.server.ts',
    'apps/web/lib/waitlist/approval.ts',
    'apps/web/lib/waitlist/paid-admission.ts',
  ];
  assert.equal(routeChangedFiles(files).shouldReview, false);
  const neighbor = 'apps/web/lib/waitlist/WaitlistReceiptPanel.tsx';
  assert.deepEqual(routeChangedFiles([...files, neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
});

test('claim payment state is non-rendering without exempting neighboring UI', () => {
  const file = 'apps/web/lib/claim/claim-verification.ts';
  assert.deepEqual(routeChangedFiles([file]), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
  const neighbor = 'apps/web/lib/claim/ClaimProofPanel.tsx';
  assert.deepEqual(routeChangedFiles([file, neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
});

// JOV-13165: the Ovie OAuth issuer is server-only token code (moved here so the
// routing-boundaries file stays under the 500-line size limit).
test('OAuth signing and startup configuration checks are non-rendering', () => {
  const files = [
    'apps/web/lib/ovie/mcp/oauth.ts',
    'apps/web/lib/env-validation-rules.ts',
  ];
  assert.deepEqual(routeChangedFiles(files), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
  const neighbor = 'apps/web/lib/ovie/mcp/SignInPanel.tsx';
  assert.deepEqual(routeChangedFiles([...files, neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
});

const origin = 'http://127.0.0.1:3100';

test('claim side effects have no visual route; adjacent UI still needs coverage', () => {
  const effects = 'apps/web/lib/onboarding/claim-side-effects.ts';
  assert.deepEqual(routeChangedFiles([effects]).routes, []);
  assert.equal(routeChangedFiles([effects]).reason, 'no-ui-change');
  const panel = 'apps/web/lib/onboarding/ClaimSideEffectsPanel.tsx';
  assert.deepEqual(routeChangedFiles([effects, panel]).missingCoverage, [
    { file: panel, reason: 'unsupported-surface' },
  ]);
});

for (const route of ['/waitlist', '/waitlist/invite']) {
  test(`routes ${route} through its actual public URL for capture`, () => {
    const plan = routeChangedFiles([`apps/web/app${route}/page.tsx`]);
    assert.deepEqual(plan.routes, [route]);
    assert.deepEqual(plan.missingCoverage, undefined);
  });

  test(`requires ${route} to reach and render Pro signup`, async () => {
    let rendered = false;
    const page = {
      url: () => `${origin}/start?plan=pro&interval=month`,
      getByTestId: id => ({
        waitFor: async options => {
          assert.equal(id, 'onboarding-chat');
          assert.equal(options.state, 'visible');
          rendered = true;
        },
      }),
    };
    const assertion = { expectedOutcome: '' };
    await assertWaitlistCapture(page, route, origin, assertion);
    assert.match(assertion.expectedOutcome, /Pro signup/);
    assert.equal(rendered, true);

    await assert.rejects(
      assertWaitlistCapture(
        { ...page, url: () => `${origin}/claim` },
        route,
        origin,
        assertion
      ),
      /did not redirect/
    );
  });
}

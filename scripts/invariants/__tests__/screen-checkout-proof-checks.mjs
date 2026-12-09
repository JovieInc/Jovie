import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  auditScreens,
  proofMeasurementFindings,
  screenProducer,
} from '../screen-audit.mjs';
import { SCREEN_PROOF_ROUTES } from '../screen-certification.mjs';
import { SCREEN_REGISTRY } from '../screen-registry.mjs';

const screenId = 'web.onboarding-checkout';
const route = '/onboarding/checkout';
const readRepo = path =>
  readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
const checkout = () => SCREEN_REGISTRY.find(screen => screen.id === screenId);

export function verifyCheckoutProducer() {
  const workflow = readRepo('.github/workflows/screenshots.yml');
  const publicSpec = readRepo(
    'apps/web/tests/product-screenshots/public-screens-proof.spec.ts'
  );
  const checkoutSpec = readRepo(
    'apps/web/tests/product-screenshots/onboarding-checkout-screen-proof.spec.ts'
  );
  assert.equal(SCREEN_PROOF_ROUTES[screenId], route);
  assert.doesNotMatch(publicSpec, /web\.onboarding-checkout/);
  assert.match(checkoutSpec, /\/api\/dev\/test-auth\/enter/);
  assert.match(
    checkoutSpec,
    /expect\(finalUrl\.pathname\)\.toBe\(proofRoute\)/
  );
  assert.match(checkoutSpec, /expect\(finalUrl\.search\)\.toBe\(''\)/);
  assert.match(checkoutSpec, /expect\(finalUrl\.hash\)\.toBe\(''\)/);
  assert.match(
    workflow,
    /tests\/product-screenshots\/onboarding-checkout-screen-proof\.spec\.ts/
  );
  for (const viewport of checkout().viewports) {
    assert.ok(
      workflow.includes(
        `screen-browser-proof-onboarding-checkout/screenshots/${viewport}.png`
      ),
      `workflow must upload the checkout ${viewport} capture`
    );
  }
  // Runs 38885464809 and 38887532509 failed this line with 404 and no path.
  assert.match(
    publicSpec,
    /expect\(\s*response\?\.status\(\),\s*`\$\{screen\.screenId\} \$\{screen\.route\}`\s*\)\.toBe\(\s*200\s*\)/
  );
  const checkoutCapture = workflow.indexOf(
    'Capture onboarding checkout screen proof'
  );
  const marketingUpload = workflow.indexOf(
    'Upload marketing-solutions screen proof'
  );
  const aboutUpload = workflow.indexOf(
    'Upload public-profile-about screen proof'
  );
  assert.ok(marketingUpload > 0);
  assert.ok(aboutUpload > 0);
  assert.ok(checkoutCapture > marketingUpload);
  assert.ok(checkoutCapture > aboutUpload);
}

export function verifyCheckoutAudit() {
  assert.deepEqual(screenProducer(screenId), { kind: 'proof-route', route });
  const screen = checkout();
  assert.deepEqual(screen.viewports, [
    'desktop',
    'mobile',
    'mobile-large',
    'ultrawide',
  ]);
  const passingProof = {
    screenId,
    viewports: screen.viewports.map(id => ({
      id,
      rendered: true,
      axe: { violations: 0 },
      overflow: { maxHorizontalPx: 0 },
      cls: { value: 0 },
      interaction: { passed: true },
      contrast: { passed: true },
      runtime: {},
    })),
  };
  const ledger = auditScreens({
    registry: [screen],
    proofs: new Map([[screenId, passingProof]]),
    headSha: 'c5cf1c76aa2b7be30d283a46de914c5b23de0140',
  });
  assert.equal(ledger.schema, 'screen-audit/v1');
  assert.equal(ledger.screens[0].verdict, 'green');
  assert.equal(ledger.screens[0].producer, 'proof-route');
  assert.deepEqual(
    proofMeasurementFindings(
      { ...passingProof, viewports: passingProof.viewports.slice(0, 2) },
      screen.viewports
    ),
    ['viewport mobile-large: unmeasured', 'viewport ultrawide: unmeasured']
  );
}

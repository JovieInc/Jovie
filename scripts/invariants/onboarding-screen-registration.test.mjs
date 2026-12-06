// ci-lane: script-contract-node
import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  classifyScreenPath,
  evaluateChangedScreens,
  SCREEN_REGISTRY,
} from './screen-certification.mjs';

const HEAD = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

it('registers the guarded onboarding fixture while still requiring exact-head proof', () => {
  const source = 'apps/web/app/(dynamic)/renders/onboarding/[surface]/page.tsx';
  assert.deepEqual(
    SCREEN_REGISTRY.find(entry => entry.id === 'web.onboarding-renders'),
    {
      id: 'web.onboarding-renders',
      platform: 'web',
      owner: 'onboarding-renders',
      sources: [source],
      viewports: ['desktop', 'mobile'],
    }
  );
  const changed = {
    changedFiles: [{ path: source, status: 'A' }],
    headSha: HEAD,
  };
  const registration = evaluateChangedScreens(changed);
  assert.deepEqual(registration.issues, []);
  assert.deepEqual(registration.changedScreens, [
    {
      id: 'web.onboarding-renders',
      verdict: 'evidence-required',
      findings: [],
    },
  ]);
  assert.deepEqual(
    evaluateChangedScreens({ ...changed, requireExternalEvidence: true })
      .issues,
    ['missing exact-head proof for web.onboarding-renders']
  );
  assert.equal(
    classifyScreenPath('apps/web/app/(dynamic)/renders/other/page.tsx').kind,
    'unregistered'
  );
});

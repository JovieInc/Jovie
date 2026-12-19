import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hasLaunchCaptureState,
  prepareLaunchCapture,
} from '../../../.github/scripts/pr-visual-capture-launch.mjs';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

test('wheel adoption captures the visible story, marketing page and profile', () => {
  const demo = 'apps/web/components/features/demo/DemoReleasePresaveSurface';
  const captures = [
    [
      `${demo}.tsx`,
      '/iframe.html?id=features-demo-demoreleasepresavesurface--default&viewMode=story',
    ],
    [
      `${demo}.stories.tsx`,
      '/iframe.html?id=features-demo-demoreleasepresavesurface--default&viewMode=story',
    ],
    [
      `${demo}.states.stories.tsx`,
      '/iframe.html?id=features-demo-demoreleasepresavesurface-states--sound-cloud-selected&viewMode=story',
    ],
    ['apps/web/app/(marketing)/smart-links/SmartLinksDemo.tsx', '/smart-links'],
    [
      'apps/web/components/features/profile/StaticListenInterface.tsx',
      '/iframe.html?id=profile-staticlisteninterface--listen-links&viewMode=story',
    ],
    [
      'apps/web/components/features/profile/StaticListenInterface.stories.tsx',
      '/iframe.html?id=profile-staticlisteninterface--listen-links&viewMode=story',
    ],
    [
      'apps/web/components/features/profile/views/ListenView.tsx',
      '/iframe.html?id=profile-views-listenview--default&viewMode=story',
    ],
    [
      'apps/web/components/features/profile/views/ListenView.stories.tsx',
      '/iframe.html?id=profile-views-listenview--default&viewMode=story',
    ],
    [
      'apps/web/components/features/profile/templates/desktop-listen-services.ts',
      '/demo/showcase/public-profile',
    ],
  ];

  for (const [file, route] of captures) {
    assert.deepEqual(routeChangedFiles([file], { fallback: false }), {
      shouldReview: true,
      routes: [route],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  }
});

test('marketing capture cannot certify a placeholder instead of release artwork', async () => {
  const route = '/smart-links';
  assert.equal(hasLaunchCaptureState(route, undefined), false);

  const pageFixture = loaded => ({
    waitForFunction: async (_predicate, selector, { timeout }) => {
      assert.equal(selector, '[data-testid="smart-links-demo"] img');
      assert.equal(timeout, 30_000);
      if (!loaded) throw new Error('Artwork did not load');
    },
  });
  await assert.rejects(
    prepareLaunchCapture(pageFixture(false), route),
    /Artwork did not load/
  );
  const observed = await prepareLaunchCapture(pageFixture(true), route);
  assert.equal(hasLaunchCaptureState(route, observed), true);
});

import assert from 'node:assert/strict';
import test from 'node:test';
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

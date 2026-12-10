const demoSurface =
  'apps/web/components/features/demo/DemoReleasePresaveSurface';
const demoStory = 'features-demo-demoreleasepresavesurface';
const listenSurface =
  'apps/web/components/features/profile/StaticListenInterface';
const listenView = 'apps/web/components/features/profile/views/ListenView';
const storyIds = new Map([
  [`${demoSurface}.tsx`, `${demoStory}--default`],
  [`${demoSurface}.stories.tsx`, `${demoStory}--default`],
  [
    `${demoSurface}.states.stories.tsx`,
    `${demoStory}-states--sound-cloud-selected`,
  ],
  [`${listenSurface}.tsx`, 'profile-staticlisteninterface--listen-links'],
  [
    `${listenSurface}.stories.tsx`,
    'profile-staticlisteninterface--listen-links',
  ],
  [`${listenView}.tsx`, 'profile-views-listenview--default'],
  [`${listenView}.stories.tsx`, 'profile-views-listenview--default'],
]);

export function smartLinkStoryRoute(file) {
  const id = storyIds.get(file);
  return id ? `/iframe.html?id=${id}&viewMode=story` : null;
}

/** @type {Array<[Set<string>, string | string[]]>} */
export const smartLinkCaptureRoutes = [
  [
    new Set(['apps/web/app/(marketing)/smart-links/SmartLinksDemo.tsx']),
    '/smart-links',
  ],
  [
    new Set([
      'apps/web/app/[username]/[slug]/page.tsx',
      'apps/web/app/r/[slug]/ReleaseLandingPage.tsx',
      'apps/web/app/r/[slug]/ReleaseLandingPage.stories.tsx',
      'apps/web/app/r/[slug]/ReleaseLandingPage.states.stories.tsx',
      'apps/web/app/r/[slug]/ReleaseLandingPage.surface.css',
      'apps/web/components/organisms/ReleaseLandingPage.stories.tsx',
      'apps/web/app/l/[code]/page.tsx',
      'apps/web/app/l/[code]/claim/page.tsx',
      // Storybook covers the claim list states; this route covers the shared chrome.
      'apps/web/components/features/smart-links/SmartLinkClaimView.tsx',
      'apps/web/components/features/smart-links/SmartLinkClaimView.stories.tsx',
      'apps/web/components/features/release/MusicServiceDial.tsx',
      'apps/web/components/features/release/SmartLinkPagePrimitives.tsx',
      'apps/web/lib/growth/loop-links.ts',
    ]),
    '/jovie-screen-fixture/screen-cert-release',
  ],
];

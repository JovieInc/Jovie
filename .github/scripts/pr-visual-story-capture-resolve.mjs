import { storyCaptureRoute } from './pr-visual-story-capture.mjs';

const groupedLinksManager =
  'apps/web/components/features/dashboard/organisms/grouped-links/GroupedLinksManager.tsx';

const adminStoryRoutes = new Map([
  [
    'apps/web/app/app/(shell)/admin/features/page.tsx',
    'admin-feature-flags-retirement--retired',
  ],
  [
    'apps/web/components/features/admin/FeatureFlagsRetirement.tsx',
    'admin-feature-flags-retirement--retired',
  ],
  [
    'apps/web/app/app/(shell)/admin/product/page.tsx',
    'admin-product-evidence-content--observed',
  ],
  [
    'apps/web/components/features/admin/ProductEvidenceContent.tsx',
    'admin-product-evidence-content--observed',
  ],
]);

const audienceInsightsStory =
  'features-dashboard-audience-audienceinsightsview--default';
const audienceInsightsFiles = new Set([
  'apps/web/components/features/dashboard/audience/AudienceInsightsView.tsx',
  'apps/web/components/features/dashboard/audience/AudienceInsightsView.stories.tsx',
]);

const releaseTasksDirectory =
  'apps/web/app/app/(shell)/releases/[releaseId]/tasks';
const artworkFaceReviewStory =
  'dashboard-release-tasks-releasetaskpage--artwork-face-review';
const artworkFaceReviewFiles = new Set([
  'apps/web/app/api/canvas/generate/route.ts',
  'apps/web/components/features/dashboard/release-tasks/ReleaseTaskPage.tsx',
  'apps/web/components/features/dashboard/release-tasks/ReleaseTaskPage.stories.tsx',
  'apps/web/lib/chat/release-writes.ts',
  'apps/web/lib/services/canvas/artwork-face-clearance.ts',
  'apps/web/lib/services/canvas/artwork-face-review.ts',
  'apps/web/lib/services/canvas/service.ts',
  ...[
    'ArtworkFaceReviewPanel.tsx',
    'LazyArtworkFaceReview.tsx',
    'ReleaseTasksRoute.tsx',
    'artwork-face-review-action.ts',
    'release-tasks-data.ts',
  ].map(file => releaseTasksDirectory + '/' + file),
]);

export const PROFILE_PUBLICATION_CAPTURE = [
  new Set([
    'apps/web/app/app/(shell)/settings/profile/ArtistProfileContent.tsx',
    'apps/web/app/app/(shell)/settings/profile/_lib/owner-profile-visibility.ts',
    'apps/web/app/app/(shell)/settings/profile/page.tsx',
    'apps/web/components/features/dashboard/organisms/settings-profile-section/ProfilePublicationPanel.tsx',
    'apps/web/components/features/dashboard/organisms/settings-profile-section/ProfilePublicationPanel.stories.tsx',
  ]),
  ['private', 'published'].map(
    state =>
      `/iframe.html?id=dashboard-organisms-profilepublicationpanel--${state}&viewMode=story`
  ),
];

export function resolveStoryCaptureRoute(file, changedFiles = []) {
  if (audienceInsightsFiles.has(file))
    return `/iframe.html?id=${audienceInsightsStory}&viewMode=story`;
  if (artworkFaceReviewFiles.has(file))
    return '/iframe.html?id=' + artworkFaceReviewStory + '&viewMode=story';
  // A track-tag change exercises TrackViewModel through the Library inspector.
  // Other edits to this shared catalog contract still capture the release demo.
  if (
    file === 'apps/web/lib/discography/types.ts' &&
    changedFiles.includes('apps/web/lib/discography/track-tags.ts')
  ) {
    return storyCaptureRoute(
      'apps/web/components/organisms/release-sidebar/TrackSidebar.tsx'
    );
  }
  const component = file.replace(/\.stories\.tsx$/, '.tsx');
  // The voice input flag removal touches shared public env and its sole consumer.
  if (
    component === groupedLinksManager ||
    (file === 'apps/web/lib/env-public.ts' &&
      changedFiles.includes(groupedLinksManager))
  ) {
    return '/iframe.html?id=features-dashboard-groupedlinks-groupedlinksmanager--default&viewMode=story';
  }

  const adminStory = adminStoryRoutes.get(component);
  if (adminStory) return `/iframe.html?id=${adminStory}&viewMode=story`;
  return storyCaptureRoute(file) ?? storyCaptureRoute(component);
}

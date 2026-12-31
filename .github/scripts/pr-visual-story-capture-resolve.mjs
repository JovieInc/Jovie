import { storyCaptureRoute } from './pr-visual-story-capture.mjs';
import { certStateRoute } from './pr-visual-story-capture-cert-states.mjs';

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
  [
    'apps/web/app/app/(shell)/admin/people/page.tsx',
    'admin-tables-contacts--tagged-view',
  ],
  [
    'apps/web/components/features/admin/contacts-table/AdminContactsTable.tsx',
    'admin-tables-contacts--tagged-view',
  ],
  [
    'apps/web/components/features/admin/contacts-table/AdminContactsTable.states.tsx',
    'admin-tables-contacts--tagged-view',
  ],
  [
    'apps/web/components/features/admin/contacts-table/ContactsTableFilters.tsx',
    'features-admin-contactstablefilters--tag-selected',
  ],
  [
    'apps/web/app/app/(shell)/admin/shipping/page.tsx',
    'admin-shipping-shippingregistry--populated',
  ],
  [
    'apps/web/app/app/(shell)/admin/shipping/ShippingRegistry.tsx',
    'admin-shipping-shippingregistry--populated',
  ],
  [
    'apps/web/app/app/(shell)/admin/playlists/page.tsx',
    'admin-playlist-drafts--populated',
  ],
  [
    'apps/web/app/app/(shell)/admin/playlists/PlaylistDrafts.tsx',
    'admin-playlist-drafts--populated',
  ],
  [
    'apps/web/app/app/(shell)/admin/playlists/draft-actions.ts',
    'admin-playlist-drafts--populated',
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

// The Work loader and its client read a database the capture runs without. The
// page story renders the real client over a finished takes stream, and covers
// them only when it ships in the same change; alone they still require proof.
const libraryPageStory =
  'apps/web/components/features/library/LibraryPage.stories.tsx';
const libraryPageFiles = new Set([
  libraryPageStory,
  'apps/web/app/app/(shell)/library/LibraryPageClient.tsx',
  'apps/web/app/app/(shell)/library/page.tsx',
]);

const contentStressInputs = new Set([
  'apps/web/lib/agent-os/design-taste-jury/change-aware.ts',
  'apps/web/lib/agent-os/design-taste-jury/content-fixture.ts',
  'apps/web/lib/agent-os/design-taste-jury/rubric.ts',
  'apps/web/lib/agent-os/design-taste-jury/types.ts',
]);

const artistClaimInputs = new Set([
  'apps/web/lib/claim/finalize.ts',
  'apps/web/lib/synthetic/private-launch-fixture.ts',
  'apps/web/lib/synthetic/prodcert-identities.ts',
]);

const playlistDraftServerStory =
  '/iframe.html?id=admin-playlist-drafts--populated&viewMode=story';

export function resolveStoryCaptureRoute(file, changedFiles = []) {
  if (file === 'apps/web/lib/playlist-drafts/drafts.server.ts')
    return playlistDraftServerStory;
  if (contentStressInputs.has(file))
    return '/iframe.html?id=design-system-content-stress--matrix&viewMode=story';
  if (file === 'apps/web/app/api/creator/route.ts')
    return '/iframe.html?id=features-creator-creatorprofile-states--error-load-failed&viewMode=story';
  if (audienceInsightsFiles.has(file))
    return `/iframe.html?id=${audienceInsightsStory}&viewMode=story`;
  if (libraryPageFiles.has(file) && changedFiles.includes(libraryPageStory))
    return '/iframe.html?id=features-library-librarypage--private-takes-arrived&viewMode=story';
  if (artworkFaceReviewFiles.has(file))
    return '/iframe.html?id=' + artworkFaceReviewStory + '&viewMode=story';
  // Renaming the fixture module leaves a deletion of the old `.mts` path in the
  // diff, so resolve that legacy path to the same claim capture.
  if (artistClaimInputs.has(file.replace(/\.mts$/, '.ts')))
    return '/iframe.html?id=features-dashboard-onboarding-onboardingv2steps--artist-confirm&viewMode=story';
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
  return (
    storyCaptureRoute(file) ??
    storyCaptureRoute(component) ??
    certStateRoute(file) ??
    certStateRoute(component)
  );
}

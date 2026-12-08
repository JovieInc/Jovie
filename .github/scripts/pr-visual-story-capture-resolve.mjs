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

export function resolveStoryCaptureRoute(file, changedFiles = []) {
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

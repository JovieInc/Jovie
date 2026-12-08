import { storyCaptureRoute } from './pr-visual-story-capture.mjs';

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

export function resolveStoryCaptureRoute(file) {
  const component = file.replace(/\.stories\.tsx$/, '.tsx');
  const adminStory = adminStoryRoutes.get(component);
  if (adminStory) return `/iframe.html?id=${adminStory}&viewMode=story`;
  return storyCaptureRoute(file) ?? storyCaptureRoute(component);
}

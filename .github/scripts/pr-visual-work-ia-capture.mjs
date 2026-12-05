// Work IA surfaces: files whose pixels render in an existing capture route.
export const DEMO_RELEASES_CAPTURE_FILES = new Set([
  'apps/web/components/features/demo/DemoReleasesExperience.tsx',
  'apps/web/components/features/demo/DemoShowcaseSurface.tsx',
  'apps/web/lib/db/queries/analytics.ts',
  'apps/web/lib/discography/types.ts',
  'apps/web/components/features/demo/DemoReleasesExperience.stories.tsx',
  'apps/web/components/features/demo/mock-release-data.ts',
  'apps/web/components/features/demo/hero-shell-releases.ts',
  'apps/web/components/features/release/ActionDial.tsx',
  'apps/web/lib/dial/dial-layout.ts',
  'apps/web/lib/constants/breadcrumb-labels.ts',
]);

// Sidebar and shell chrome visible in the loaded /app/chat shell.
export const WORK_IA_NAV_CAPTURE_FILES = [
  'apps/web/components/features/dashboard/dashboard-nav/config.ts',
  'apps/web/lib/app-shell/HeaderSearchFieldLazy.tsx',
  'apps/web/lib/app-shell/ConnectedTasksNavCount.tsx',
  'apps/web/lib/app-shell/withTasksCount.tsx',
];

// Library, rich text, insights and design studio files render in demo showcase
// surfaces (the analytics surface carries the insights panel).
/** @type {Array<[Set<string>, string]>} */
export const WORK_IA_SHOWCASE_CAPTURE_ROUTES = [
  [
    new Set([
      'apps/web/app/api/library/documents/[id]/revisions/route.ts',
      'apps/web/app/app/(shell)/library/CreatorDocumentsWorkspace.tsx',
      'apps/web/app/app/(shell)/library/DocumentEditorHeader.stories.tsx',
      'apps/web/app/app/(shell)/library/DocumentVersionStrip.stories.tsx',
      'apps/web/components/features/demo/DemoDesignStudioShowcase.tsx',
      'apps/web/lib/db/creator-documents/revisions.ts',
      'apps/web/lib/design-studio/library-preview.tsx',
      'apps/web/lib/design-studio/registry.tsx',
      'apps/web/lib/design-studio/studio-frame.tsx',
      'apps/web/lib/rich-text/document.ts',
      'apps/web/lib/rich-text/extensions.ts',
      'apps/web/lib/rich-text/release-mention.ts',
    ]),
    '/demo/showcase/shell-library',
  ],
  [
    new Set([
      'apps/web/components/features/dashboard/insights/InsightsOverview.stories.tsx',
      'apps/web/components/features/dashboard/insights/InsightsOverview.tsx',
      'apps/web/components/features/dashboard/insights/InsightsPanel.tsx',
    ]),
    '/demo/showcase/analytics',
  ],
];

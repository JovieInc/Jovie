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

// The private documents workspace and its editor render through the
// document-editor app fixture (lib/screen-cert/DocumentEditorRenderFixture.tsx):
// the real CreatorDocumentsWorkspace with a script open, its header, meta line
// and version strip seeded with the history the revisions route and its
// query return, and the rich text body (schema, extensions, release mention).
export const DOCUMENT_EDITOR_CAPTURE_ROUTE =
  '/renders/surfaces/document-editor';
export const DOCUMENT_EDITOR_CAPTURE_FILES = new Set([
  'apps/web/app/api/library/documents/[id]/revisions/route.ts',
  'apps/web/app/app/(shell)/library/CreatorDocumentsWorkspace.tsx',
  'apps/web/app/app/(shell)/library/DocumentEditorHeader.stories.tsx',
  'apps/web/app/app/(shell)/library/DocumentEditorHeader.tsx',
  'apps/web/app/app/(shell)/library/DocumentVersionStrip.stories.tsx',
  'apps/web/app/app/(shell)/library/DocumentVersionStrip.tsx',
  'apps/web/app/app/(shell)/library/editor-meta.ts',
  'apps/web/lib/db/creator-documents/revisions.ts',
  'apps/web/lib/rich-text/document.ts',
  'apps/web/lib/rich-text/extensions.ts',
  'apps/web/lib/rich-text/release-mention.ts',
  'apps/web/lib/screen-cert/DocumentEditorRenderFixture.tsx',
]);

// Design studio and insights files render in demo showcase surfaces (the
// analytics surface carries the insights panel).
/** @type {Array<[Set<string>, string]>} */
export const WORK_IA_SHOWCASE_CAPTURE_ROUTES = [
  [DOCUMENT_EDITOR_CAPTURE_FILES, DOCUMENT_EDITOR_CAPTURE_ROUTE],
  [
    new Set([
      'apps/web/components/features/demo/DemoDesignStudioShowcase.tsx',
      'apps/web/lib/design-studio/library-preview.tsx',
      'apps/web/lib/design-studio/registry.tsx',
      'apps/web/lib/design-studio/studio-frame.tsx',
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

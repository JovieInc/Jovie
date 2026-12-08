// Exact source files exercised by interaction stories. Keep neighboring
// surfaces unsupported until a real consumer story exercises them.
const editorRoute =
  '/iframe.html?id=organisms-richtexteditor--document&viewMode=story';
const undoRoute =
  '/iframe.html?id=dashboard-opportunity-inbox-tour-date-recovery--keyboard-undo&viewMode=story';

export const interactionStoryRoutes = [
  [
    'apps/web/components/features/opportunity-inbox/OpportunityInboxTourDateRow.tsx',
    '/iframe.html?id=features-opportunityinbox-opportunityinboxtourdaterow--pending&viewMode=story',
  ],
  [
    'apps/web/lib/app-shell/mobile-swipe-target.ts',
    '/iframe.html?id=organisms-authshell--mobile-three-screen&viewMode=story',
  ],
  ...[
    'components/organisms/RichTextEditor.module.css',
    'components/organisms/RichTextEditor.stories.tsx',
    'components/organisms/RichTextEditor.tsx',
    'lib/rich-text/document.ts',
    'lib/rich-text/editor-commands.ts',
    'lib/rich-text/extensions.ts',
  ].map(file => [`apps/web/${file}`, editorRoute]),
  ...[
    'components/features/opportunity-inbox/OpportunityInboxTourDateSections.tsx',
    'components/features/opportunity-inbox/useInboxTourDateUndo.ts',
    'components/features/opportunity-inbox/OpportunityInboxPageClient.undo.stories.tsx',
    'lib/queries/useTourDateReviewMutations.ts',
  ].map(file => [`apps/web/${file}`, undoRoute]),
  [
    'apps/web/components/features/admin/SpotifyAccountIdentity.tsx',
    '/iframe.html?id=features-admin-spotifyaccountidentity--display-name&viewMode=story',
  ],
  ...['AdminWaitlistTableUnified.tsx', 'utils/column-renderers.tsx'].map(
    file => [
      `apps/web/components/features/admin/waitlist-table/${file}`,
      '/iframe.html?id=admin-tables-waitlist--identity-links&viewMode=story',
    ]
  ),
];

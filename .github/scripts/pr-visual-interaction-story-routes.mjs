// Exact source files exercised by interaction stories. Keep neighboring
// surfaces unsupported until a real consumer story exercises them.
const editorRoute =
  '/iframe.html?id=organisms-richtexteditor--document&viewMode=story';
const undoRoute =
  '/iframe.html?id=dashboard-opportunity-inbox-tour-date-recovery--keyboard-undo&viewMode=story';

const trackInspectorRoute =
  '/iframe.html?id=dashboard-organisms-releaseprovidermatrix-trackrow--track-tag-inspector&viewMode=story';
const trackDetailRoute =
  '/iframe.html?id=organisms-releasesidebar-trackdetailpanel-states--partial-tags&viewMode=story';

export const interactionStoryRoutes = [
  ...[
    'components/features/release/ActionDial.tsx',
    'components/features/release/ActionDial.stories.tsx',
    'lib/dial/action-dial-chrome.tsx',
    'lib/dial/dial-engine.ts',
    'lib/dial/dial-layout.ts',
  ].map(file => [
    `apps/web/${file}`,
    '/iframe.html?id=release-actiondial--provider-picker&viewMode=story',
  ]),
  ...['.tsx', '.stories.tsx'].map(extension => [
    `apps/web/components/molecules/drawer/DrawerPropertyRow${extension}`,
    '/iframe.html?id=molecules-drawer-drawerpropertyrow--empty-value&viewMode=story',
  ]),
  ...['.tsx', '.stories.tsx'].map(extension => [
    `apps/web/components/features/admin/certifications/CertificationDetailRail${extension}`,
    '/iframe.html?id=features-admin-certifications-certificationdetailrail--review-ready&viewMode=story',
  ]),
  ...['.tsx', '.stories.tsx'].map(extension => [
    `apps/web/components/features/admin/layout/AdminDetailRail${extension}`,
    '/iframe.html?id=features-admin-layout-admindetailrail--open&viewMode=story',
  ]),
  ...['.tsx', '.stories.tsx'].map(extension => [
    `apps/web/components/features/dashboard/organisms/tour-dates/TourDateSidebar${extension}`,
    '/iframe.html?id=features-dashboard-tourdates-tourdatesidebar--selected&viewMode=story',
  ]),
  ...[
    [
      'ReleaseProviderMatrix.tsx',
      'dashboard-releases-releaseprovidermatrix--dense',
    ],
    [
      'ReleaseProviderMatrixNotices.tsx',
      'dashboard-releases-connectedreleaseemptystate-states--partial-import-progress',
    ],
    [
      'ReleaseProviderMatrixNotices.states.stories.tsx',
      'dashboard-releases-connectedreleaseemptystate-states--partial-import-progress',
    ],
    [
      'SmartLinkGateBanner.tsx',
      'dashboard-organisms-releaseprovidermatrix-smartlinkgatebanner-states--permission-denied-unreleased-on-free-plan',
    ],
    [
      'SmartLinkGateBanner.states.stories.tsx',
      'dashboard-organisms-releaseprovidermatrix-smartlinkgatebanner-states--permission-denied-unreleased-on-free-plan',
    ],
  ].map(([file, id]) => [
    `apps/web/components/features/dashboard/organisms/release-provider-matrix/${file}`,
    `/iframe.html?id=${id}&viewMode=story`,
  ]),
  [
    'apps/web/components/molecules/filters/ActiveFilterPill.tsx',
    '/iframe.html?id=dashboard-releases-releasefilterdropdown--keyboard-focus&viewMode=story',
  ],
  ...[
    'ReleaseTableSubheader.tsx',
    'ReleaseTableSubheader.states.stories.tsx',
  ].map(file => [
    `apps/web/components/features/dashboard/organisms/release-provider-matrix/${file}`,
    '/iframe.html?id=dashboard-releasetable-releasetablesubheader-states--long-content-many-releases&viewMode=story',
  ]),
  [
    'apps/web/components/features/opportunity-inbox/OpportunityInboxTourDateRow.tsx',
    '/iframe.html?id=features-opportunityinbox-opportunityinboxtourdaterow--pending&viewMode=story',
  ],
  [
    'apps/web/lib/app-shell/mobile-swipe-target.ts',
    '/iframe.html?id=organisms-authshell--mobile-three-screen&viewMode=story',
  ],
  ...[
    'components/features/dashboard/organisms/release-provider-matrix/components/TrackRow.tsx',
    'components/features/dashboard/organisms/release-provider-matrix/hooks/useExpandedTracks.ts',
    'components/organisms/release-sidebar/TrackMetaSummary.tsx',
    'components/organisms/release-sidebar/TrackSidebar.tsx',
    'components/organisms/release-sidebar/track-provider-confidence.ts',
    'components/organisms/release-sidebar/useTrackTagEditor.ts',
    'components/shell/InlineEditRow.tsx',
    'lib/discography/track-tags.ts',
  ].map(file => [`apps/web/${file}`, trackInspectorRoute]),
  ...[
    'components/organisms/release-sidebar/TrackDetailPanel.tsx',
    'components/organisms/release-sidebar/TrackDetailPanel.states.stories.tsx',
  ].map(file => [`apps/web/${file}`, trackDetailRoute]),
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
  ...['.tsx', '.stories.tsx', '.states.stories.tsx'].map(extension => [
    `apps/web/components/features/dashboard/organisms/dashboard-audience-table/cells/AudienceAlertsCell${extension}`,
    '/iframe.html?id=dashboard-organisms-dashboardaudiencetable-cells-audiencealertscell-states--long-content-all-channels&viewMode=story',
  ]),
  ...[
    ['AudienceTypeBadge', 'audiencetypebadge--spotify'],
    ['AudienceTouringBadge', 'audiencetouringbadge--default'],
    ['AudienceUserCell', 'audienceusercell--bot'],
  ].flatMap(([component, story]) =>
    ['.tsx', '.stories.tsx'].map(extension => [
      `apps/web/components/organisms/table/atoms/${component}${extension}`,
      `/iframe.html?id=organisms-table-atoms-${story}&viewMode=story`,
    ])
  ),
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
  ...[
    'AdminWaitlistTableWithViews.tsx',
    'AdminWaitlistTableWithViews.stories.tsx',
    'AdminWaitlistTableWithViews.states.stories.tsx',
  ].map(file => [
    `apps/web/components/features/admin/waitlist-table/${file}`,
    '/iframe.html?id=admin-tables-waitlistwithviews--integrity-and-selection&viewMode=story',
  ]),
  ...[
    'DashboardHeaderActionButton.tsx',
    'DashboardHeaderActionButton.stories.tsx',
  ].map(file => [
    `apps/web/components/features/dashboard/atoms/${file}`,
    '/iframe.html?id=dashboard-atoms-dashboardheaderactionbutton--icon-only&viewMode=story',
  ]),
];

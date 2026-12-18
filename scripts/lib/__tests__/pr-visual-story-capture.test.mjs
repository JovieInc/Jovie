import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  routeChangedFiles,
  validateCaptureManifest,
} from '../../../.github/scripts/pr-visual-review.mjs';

describe('rendered visual evidence', () => {
  it('captures the homepage claim handle field through its hero story', () => {
    const result = routeChangedFiles([
      'apps/web/components/features/home/claim-handle/ClaimHandleForm.tsx',
    ]);

    expect(result.missingCoverage).toBeUndefined();
    expect(result.routes).toEqual([
      '/iframe.html?id=marketing-forms-claimhandleform--hero&viewMode=story',
    ]);
  });

  it('captures artwork rights changes through the release checklist face review', () => {
    const tasks = 'apps/web/app/app/(shell)/releases/[releaseId]/tasks';
    const result = routeChangedFiles([
      tasks + '/ReleaseTasksRoute.tsx',
      tasks + '/ArtworkFaceReviewPanel.tsx',
      tasks + '/LazyArtworkFaceReview.tsx',
      tasks + '/artwork-face-review-action.ts',
      tasks + '/release-tasks-data.ts',
      'apps/web/app/api/canvas/generate/route.ts',
      'apps/web/lib/services/canvas/artwork-face-review.ts',
      'apps/web/lib/services/canvas/artwork-face-clearance.ts',
      'apps/web/components/features/dashboard/release-tasks/ReleaseTaskPage.tsx',
    ]);

    expect(result.missingCoverage).toBeUndefined();
    expect(result.routes).toEqual([
      '/iframe.html?id=dashboard-release-tasks-releasefaceapprovals--release-workflow&viewMode=story',
      '/iframe.html?id=dashboard-release-tasks-releasetaskpage--artwork-face-review&viewMode=story',
    ]);
  });

  it('captures the Library track-tag edit and preserves the audio trim journey', () => {
    const result = routeChangedFiles([
      'apps/web/app/api/library/audio/snippet/route.ts',
      'apps/web/app/app/(shell)/dashboard/releases/track-tag-actions.ts',
      'apps/web/components/features/dashboard/organisms/release-provider-matrix/components/TrackRow.tsx',
      'apps/web/components/features/dashboard/organisms/release-provider-matrix/hooks/useExpandedTracks.ts',
      'apps/web/components/organisms/release-sidebar/TrackSidebar.tsx',
      'apps/web/components/organisms/release-sidebar/TrackDetailPanel.tsx',
      'apps/web/components/shell/InlineEditRow.tsx',
      'apps/web/lib/discography/release-track-loader.ts',
      'apps/web/lib/discography/track-tags.ts',
      'apps/web/lib/discography/types.ts',
    ]);

    expect(result.missingCoverage).toBeUndefined();
    expect(result.routes).toEqual([
      '/iframe.html?id=dashboard-organisms-releaseprovidermatrix-trackrow--track-tag-inspector&viewMode=story',
      '/iframe.html?id=organisms-releasesidebar-trackdetailpanel-states--partial-tags&viewMode=story',
      '/renders/surfaces/library-work?capture=audio',
    ]);
  });

  it('captures the links manager and its voice input env cleanup in the owning story', () => {
    const manager =
      'apps/web/components/features/dashboard/organisms/grouped-links/GroupedLinksManager';
    const env = 'apps/web/lib/env-public.ts';
    const routing = routeChangedFiles([
      `${manager}.tsx`,
      `${manager}.stories.tsx`,
      `${manager}.test.tsx`,
      env,
    ]);

    expect(routing.missingCoverage).toBeUndefined();
    expect(routing.routes).toEqual([
      '/iframe.html?id=features-dashboard-groupedlinks-groupedlinksmanager--default&viewMode=story',
    ]);
    expect(routeChangedFiles([env]).missingCoverage).toEqual([
      { file: env, reason: 'unsupported-surface' },
    ]);
  });

  it('captures Ovie list query changes through the populated list workspace', () => {
    const routing = routeChangedFiles([
      'apps/web/lib/queries/useOvieListsQuery.ts',
    ]);
    expect(routing.routes).toEqual([
      '/iframe.html?id=features-admin-lists-ovielistworkspace--members-and-suggestions&viewMode=story',
    ]);
    expect(routing.missingCoverage).toBeUndefined();
  });

  it('captures tour-date recovery through the real Inbox consumer story', () => {
    for (const file of [
      'components/features/opportunity-inbox/OpportunityInboxTourDateSections.tsx',
      'components/features/opportunity-inbox/useInboxTourDateUndo.ts',
      'components/features/opportunity-inbox/OpportunityInboxPageClient.undo.stories.tsx',
      'lib/queries/useTourDateReviewMutations.ts',
    ]) {
      const routing = routeChangedFiles([`apps/web/${file}`]);
      expect(routing.routes).toEqual([
        '/iframe.html?id=dashboard-opportunity-inbox-tour-date-recovery--keyboard-undo&viewMode=story',
      ]);
      expect(routing.missingCoverage).toBeUndefined();
    }
  });

  it.each([
    [
      'apps/web/components/features/opportunity-inbox/OpportunityInboxTourDateRow.tsx',
      'features-opportunityinbox-opportunityinboxtourdaterow--pending',
    ],
    [
      'apps/web/lib/app-shell/mobile-swipe-target.ts',
      'organisms-authshell--mobile-three-screen',
    ],
  ])(
    'captures the owning story for mobile gesture source %s',
    (file, story) => {
      const routing = routeChangedFiles([file]);
      expect(routing.routes).toEqual([
        '/iframe.html?id=' + story + '&viewMode=story',
      ]);
      expect(routing.missingCoverage).toBeUndefined();
    }
  );

  it.each([
    [
      'components/features/dashboard/organisms/release-provider-matrix/ReleaseFilterDropdown',
      'dashboard-releases-releasefilterdropdown--keyboard-focus',
    ],
    [
      'components/molecules/filters/TableFilterDropdown',
      'molecules-filters-tablefilterdropdown--keyboard-focus',
    ],
  ])('captures the actual filter owner and story for %s', (file, story) => {
    for (const suffix of ['.tsx', '.stories.tsx']) {
      const routing = routeChangedFiles([`apps/web/${file}${suffix}`]);
      expect(routing.routes).toEqual([
        `/iframe.html?id=${story}&viewMode=story`,
      ]);
      expect(routing.missingCoverage).toBeUndefined();
    }
  });

  it('captures reflow for the release toolbar and active filter pill', () => {
    const release =
      'apps/web/components/features/dashboard/organisms/release-provider-matrix';
    const routing = routeChangedFiles([
      'apps/web/components/molecules/filters/ActiveFilterPill.tsx',
      `${release}/ReleaseTableSubheader.tsx`,
      `${release}/ReleaseTableSubheader.states.stories.tsx`,
    ]);
    expect(routing.missingCoverage).toBeUndefined();
    expect(routing.routes).toEqual([
      '/iframe.html?id=dashboard-releases-releasefilterdropdown--keyboard-focus&viewMode=story',
      '/iframe.html?id=dashboard-releasetable-releasetablesubheader-states--long-content-many-releases&viewMode=story',
    ]);
  });

  it('keeps unrelated release-provider surfaces fail-closed', () => {
    const file =
      'apps/web/components/features/dashboard/organisms/release-provider-matrix/UnmappedReleasePanel.tsx';
    expect(routeChangedFiles([file]).missingCoverage).toEqual([
      { file, reason: 'unsupported-surface' },
    ]);
  });

  it('captures the Ovie bottleneck banner transitions when its refresh changes', () => {
    expect(
      routeChangedFiles(['apps/web/lib/queries/usePipelineBottleneckQuery.ts'])
    ).toMatchObject({
      routes: [
        '/iframe.html?id=features-home-pipelinebottleneckbanner--state-transitions&viewMode=story',
      ],
      review_status: 'advisory',
    });
  });

  it('captures both release document surfaces for the attachment change', () => {
    expect(
      routeChangedFiles([
        'apps/web/app/app/(shell)/library/DocumentReleasePicker.tsx',
        'apps/web/app/app/(shell)/library/ReleaseDocumentsPanel.tsx',
        'apps/web/app/api/library/documents/releases/route.ts',
        'apps/web/lib/db/creator-documents/document-queries.ts',
      ])
    ).toEqual({
      shouldReview: true,
      routes: [
        '/iframe.html?id=app-library-release-document-attachment--attached-draft&viewMode=story',
        '/iframe.html?id=app-library-release-document-attachment--release-inspector&viewMode=story',
      ],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });

  it('captures the shortcut catalog and the audio volume control', () => {
    expect(
      routeChangedFiles([
        'apps/web/lib/keyboard-shortcuts.ts',
        'apps/web/lib/shortcuts.ts',
        'apps/web/components/shell/AudioBar.tsx',
      ])
    ).toEqual({
      shouldReview: true,
      routes: [
        '/iframe.html?id=organisms-keyboardshortcutssheet--default&viewMode=story',
        '/iframe.html?id=shell-audiobar--volume&viewMode=story',
      ],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });

  it('accepts more than seven fully captured surfaces and rejects unplanned evidence', () => {
    const routes = Array.from(
      { length: 11 },
      (_, index) => `/surface-${index}`
    );
    const viewports = { desktop: {}, mobile: {} };
    const captures = routes.flatMap(route =>
      Object.keys(viewports).map(viewport => ({
        route,
        viewport,
        status: 'captured',
        path: `${viewport}${route}.png`,
      }))
    );
    expect(validateCaptureManifest({ routes, viewports, captures }).ok).toBe(
      true
    );
    const wrongRoute = { ...captures[0], route: '/unplanned' };
    const result = validateCaptureManifest({
      routes,
      viewports,
      captures: [wrongRoute, ...captures.slice(1)],
    });
    expect(result.failures).toContain('unexpected capture /unplanned::desktop');
    expect(result.failures).toContain('missing capture /surface-0::desktop');
  });

  it.each([
    'components/organisms/RichTextEditor.module.css',
    'components/organisms/RichTextEditor.stories.tsx',
    'components/organisms/RichTextEditor.tsx',
    'lib/rich-text/document.ts',
    'lib/rich-text/editor-commands.ts',
    'lib/rich-text/extensions.ts',
  ])('captures %s through the shared editor story', file => {
    const routing = routeChangedFiles([`apps/web/${file}`]);
    expect(routing.routes).toEqual([
      '/iframe.html?id=organisms-richtexteditor--document&viewMode=story',
    ]);
    expect(routing.missingCoverage).toBeUndefined();
  });

  it('routes the design review inbox workbench and page to its catalog story', () => {
    const files = [
      'app/app/(shell)/admin/design-review/page.tsx',
      'components/features/admin/design-review-inbox/DesignReviewInboxWorkbench.stories.tsx',
      'components/features/admin/design-review-inbox/DesignReviewInboxWorkbench.tsx',
    ].map(file => `apps/web/${file}`);
    const routing = routeChangedFiles(files);
    expect(routing.routes).toEqual([
      '/iframe.html?id=features-admin-designreviewinbox-designreviewinboxworkbench--catalog&viewMode=story',
    ]);
    expect(routing.missingCoverage).toBeUndefined();
  });

  it('routes the Operator Inbox and its data sources to the seven-case story', () => {
    const files = [
      'app/app/(shell)/admin/inbox/page.tsx',
      'components/features/admin/hud/OvieInbox.stories.tsx',
      'components/features/admin/hud/OvieInbox.tsx',
      'components/features/admin/hud/useOvieInboxDecisions.ts',
      'lib/hud/linear-actions.ts',
      'lib/ovie/discuss-decision.ts',
      'lib/ovie/inbox-decision-request.ts',
      'lib/ovie/inbox.server.ts',
      'lib/ovie/inbox.ts',
      'lib/ovie/read-operator-asks.ts',
      'lib/ovie/summer-cards.server.ts',
    ].map(file => `apps/web/${file}`);
    const routing = routeChangedFiles(files);
    expect(routing.routes).toEqual([
      '/iframe.html?id=features-admin-hud-ovieinbox--full-queue&viewMode=story',
    ]);
    expect(routing.missingCoverage).toBeUndefined();
  });

  it('requires the screenshot-backed Inbox story for buyer card contract changes', () => {
    const routing = routeChangedFiles([
      'apps/web/lib/ovie/summer-card-digest.ts',
      'apps/web/lib/ovie/summer-cards.ts',
    ]);
    expect(routing.routes).toEqual([
      '/iframe.html?id=features-admin-hud-ovieinbox--buyer-check&viewMode=story',
    ]);
    expect(routing.missingCoverage).toBeUndefined();
  });

  it('captures the chat composer dock independently of the Inbox panel', () => {
    const result = routeChangedFiles([
      'apps/web/components/features/admin/hud/OvieComposerDock.tsx',
    ]);
    expect(result.routes).toEqual([
      '/iframe.html?id=features-admin-hud-oviecomposerdock--pending&viewMode=story',
    ]);
    expect(result.missingCoverage).toBeUndefined();
  });

  it('requires rendered evidence for audience contact actions and library sharing', () => {
    const root = 'apps/web/components/features';
    const audience = 'dashboard/organisms/dashboard-audience-table';
    const files = [
      `${audience}/audience-actions.tsx`,
      `${audience}/audience-actions.stories.tsx`,
      `${audience}/cells/AudienceActionCell.tsx`,
      `${audience}/cells/AudienceActionCell.stories.tsx`,
      `${audience}/cells/AudienceActionCell.states.stories.tsx`,
      `${audience}/types.ts`,
      `${audience}/utils/column-renderers.tsx`,
      'library-asset-share/LibraryAssetSharePanel.tsx',
      'library-asset-share/LibraryAssetSharePanel.stories.tsx',
      'library-asset-share/LibraryAssetSharePanel.states.stories.tsx',
      'library-asset-share/LibraryAssetShareSurface.tsx',
      'library-asset-share/LibraryAssetShareSurface.stories.tsx',
      'library-share/LibraryShareDropCreator.tsx',
      'library-share/LibraryShareDropCreator.stories.tsx',
    ].map(file => `${root}/${file}`);
    const routing = routeChangedFiles(files);
    expect(routing.missingCoverage).toBeUndefined();
    expect(routing.routes).toHaveLength(8);
    expect(routing.routes).toContain('/demo/audience?capture=crm');
    for (const file of files) {
      expect(routeChangedFiles([file]).routes).toHaveLength(1);
    }
  });

  it.each([
    [
      'features/dashboard/organisms/dashboard-audience-table/cells/AudienceAlertsCell.tsx',
      'dashboard-organisms-dashboardaudiencetable-cells-audiencealertscell-states--long-content-all-channels',
    ],
    [
      'organisms/table/atoms/AudienceTypeBadge.tsx',
      'organisms-table-atoms-audiencetypebadge--spotify',
    ],
    [
      'organisms/table/atoms/AudienceTouringBadge.tsx',
      'organisms-table-atoms-audiencetouringbadge--default',
    ],
    [
      'organisms/table/atoms/AudienceUserCell.tsx',
      'organisms-table-atoms-audienceusercell--bot',
    ],
  ])('routes %s to its rendered chip story', (file, storyId) => {
    const routing = routeChangedFiles([`apps/web/components/${file}`]);
    expect(routing.routes).toEqual([
      `/iframe.html?id=${storyId}&viewMode=story`,
    ]);
    expect(routing.missingCoverage).toBeUndefined();
  });

  it('routes money, release clicks and loading charts to their responsive fixture', () => {
    const route =
      '/iframe.html?id=ui-charts-consumers--chart-states&viewMode=story';
    for (const file of [
      'apps/web/app/app/money/MoneyTrendChart.tsx',
      'apps/web/components/features/dashboard/organisms/release-provider-matrix/shell-releases/ReleaseClicksSparkline.tsx',
      'apps/web/components/features/dashboard/ChartConsumers.stories.tsx',
      'apps/web/components/molecules/ContentChartState.tsx',
      'packages/ui/charts/line-chart.stories.tsx',
      'packages/ui/charts/line-chart.tsx',
    ]) {
      const routing = routeChangedFiles([file]);
      expect(routing.routes).toEqual([route]);
      expect(routing.missingCoverage).toBeUndefined();
    }
  });

  it.each([
    [
      'apps/web/components/features/admin/MetricsChart.tsx',
      'features-admin-metricschart--populated',
    ],
    [
      'apps/web/components/features/admin/WeeklyTrendChart.tsx',
      'features-admin-weeklytrendchart--default',
    ],
    [
      'apps/web/components/features/opportunity-inbox/OpportunityInboxReportCard.tsx',
      'features-opportunityinbox-opportunityinboxreportcard--up',
    ],
    [
      'apps/web/lib/design/metric-tone.ts',
      'features-admin-metricschart--populated',
    ],
  ])('captures the metric marks or delta rendered by %s', (file, story) => {
    const routing = routeChangedFiles([file]);
    expect(routing.routes).toEqual([`/iframe.html?id=${story}&viewMode=story`]);
    expect(routing.missingCoverage).toBeUndefined();
  });

  it('requires observed Storybook identity for changed components without an app route', () => {
    const routing = routeChangedFiles([
      'apps/web/components/features/home/HeroSpotifyResults.tsx',
      'apps/web/components/features/home/HeroSpotifyResults.stories.tsx',
    ]);
    const id = 'marketing-sections-herospotifyresults--results';
    const route = `/iframe.html?id=${id}&viewMode=story`;
    expect(routing.routes).toEqual([route]);
    expect(routing.missingCoverage).toBeUndefined();

    const captures = ['desktop', 'mobile'].map(viewport => ({
      route,
      viewport,
      status: 'captured',
      path: `${viewport}.png`,
      observed: { storyId: id },
    }));
    expect(validateCaptureManifest({ ...routing, captures }).ok).toBe(true);
    captures[0].observed.storyId = 'other-story';
    expect(
      validateCaptureManifest({ ...routing, captures }).failures
    ).toContain(`missing observed story ${route}::desktop`);
  });
});

describe('footer interaction proof follows the theme switching flag', () => {
  it('runs the footer theme-control proof only for theme-switching builds', () => {
    const capture = readFileSync(
      '.github/scripts/pr-visual-review-capture.mjs',
      'utf8'
    );
    const footer = readFileSync(
      '.github/scripts/pr-visual-capture-footer.mjs',
      'utf8'
    );
    expect(capture).toContain('await runFooterInteractionProof(');
    expect(footer).toContain(
      'if (!isThemeSwitchingBuild(process.env)) return;'
    );
    expect(footer).toContain("return flag === '1' || flag === 'true';");
    expect(footer).toContain('NEXT_PUBLIC_FEATURE_THEME_SWITCHING');
  });
});

const story = id => `/iframe.html?id=${id}&viewMode=story`;

describe('story capture for pages and fan-facing templates', () => {
  it.each([
    [
      'apps/web/app/app/(shell)/admin/chat-playground/ChatUiPlayground.tsx',
      'internal-chatuiplayground--catalog',
    ],
    [
      'apps/web/app/app/(shell)/dashboard/release-plan/page.tsx',
      'pages-dashboard-release-plan--empty',
    ],
    [
      'apps/web/lib/email/templates/release-day-notification.ts',
      'pages-fan-notifications--release-day',
    ],
    [
      'apps/web/lib/notifications/client.ts',
      'pages-fan-notifications--subscribe-confirmation',
    ],
    [
      'apps/web/components/features/library-share/LibraryShareDropSurface.tsx',
      'public-routes-librarysharedrop-states--expired',
    ],
  ])('captures %s through its story', (file, id) => {
    const routing = routeChangedFiles([file]);
    expect(routing.routes).toEqual([story(id)]);
    expect(routing.missingCoverage).toBeUndefined();
  });

  it('still fails closed for an unmapped admin page', () => {
    const file = 'apps/web/app/app/(shell)/admin/other/page.tsx';
    expect(routeChangedFiles([file]).missingCoverage).toEqual([
      { file, reason: 'unsupported-surface' },
    ]);
  });

  it('captures Audience People display-name fixes through the admin contacts story', () => {
    const routing = routeChangedFiles([
      'apps/web/components/features/admin/contacts-table/AdminContactsTable.stories.tsx',
      'apps/web/components/features/admin/contacts-table/AdminContactsTable.tsx',
      'apps/web/components/features/admin/contacts-table/admin-contact-table-shared.stories.tsx',
      'apps/web/components/features/admin/contacts/AdminContactStageMark.stories.tsx',
      'apps/web/components/features/admin/contacts-table/admin-contact-table-shared.tsx',
      'apps/web/lib/admin/canonical-contact-source-rows.ts',
      'apps/web/lib/admin/contacts.ts',
      'apps/web/lib/contacts/person-display-name.ts',
    ]);
    expect(routing.missingCoverage).toBeUndefined();
    expect(routing.routes).toEqual([
      '/iframe.html?id=admin-tables-contacts--default&viewMode=story',
    ]);
  });
});

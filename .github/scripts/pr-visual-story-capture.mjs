import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { interactionStoryRoutes } from './pr-visual-interaction-story-routes.mjs';
import { registerCertStateStoryRoutes } from './pr-visual-story-capture-cert-states.mjs';
import { registerAdminContactsStoryRoutes } from './pr-visual-story-capture-admin-contacts.mjs';
import { registerDesignReviewInboxStoryRoutes } from './pr-visual-story-capture-design-review-inbox.mjs';
import { registerGrowthStoryRoutes } from './pr-visual-story-capture-growth.mjs';

const stories = [
  [
    'admin/CapabilityEvidenceMatrix.tsx',
    'admin-capabilityevidencematrix--configured-unobserved',
  ],
  [
    'admin/FunnelMetricsStrip.tsx',
    'features-admin-funnelmetricsstrip-states--partial-mercury-unavailable',
  ],
  [
    'admin/FunnelMetricsStrip.states.stories.tsx',
    'features-admin-funnelmetricsstrip-states--partial-mercury-unavailable',
  ],
  [
    'admin/hud/FounderConversionHud.tsx',
    'admin-hud-founderconversionhud--default',
  ],
  [
    'admin/hud/FounderConversionHud.stories.tsx',
    'admin-hud-founderconversionhud--default',
  ],
  ['admin/MetricsChart.tsx', 'features-admin-metricschart--populated'],
  ['admin/WeeklyTrendChart.tsx', 'features-admin-weeklytrendchart--default'],
  [
    'opportunity-inbox/OpportunityInboxReportCard.tsx',
    'features-opportunityinbox-opportunityinboxreportcard--up',
  ],
  ['admin/hud/HudKpiSubgrid.tsx', 'features-admin-hud-hudkpisubgrid--default'],
  [
    'admin/hud/HudKpiSubgrid.stories.tsx',
    'features-admin-hud-hudkpisubgrid--default',
  ],
  [
    'admin/hud/OvieComposerDock.tsx',
    'features-admin-hud-oviecomposerdock--pending',
  ],
  [
    'admin/hud/HudShipperPanels.tsx',
    'features-admin-hud-hudshipperpanels--partial',
  ],
  [
    'admin/table/AdminTableShell.states.stories.tsx',
    'features-admin-admintableshell-states--long-content-scrolling-body',
  ],
  [
    'admin/wiki/WikiPageArticle.states.stories.tsx',
    'features-admin-wiki-wikipagearticle-states--rtl-article',
  ],
  [
    'alerts/AlertGrowthLanding.tsx',
    'features-alerts-alertgrowthlanding--default',
  ],
  [
    'dashboard/dashboard-nav/CustomerNavMoreMenu.states.stories.tsx',
    'dashboard-nav-customernavmoremenu-states--rtl-trigger',
  ],
  [
    'dashboard/atoms/CopyLinkInput.tsx',
    'dashboard-atoms-copylinkinput--default',
  ],
  [
    'dashboard/molecules/MatchConfidenceBreakdown.tsx',
    'dashboard-molecules-matchconfidencebreakdown--medium-confidence',
  ],
  [
    'dashboard/molecules/UniversalLinkInputPlatformSelector.tsx',
    'features-dashboard-molecules-universallinkinputplatformselector--rtl-open-menu',
  ],
  [
    'dashboard/organisms/LiquidGlassMenu.states.stories.tsx',
    'dashboard-organisms-liquidglassmenu-states--long-content-labels',
  ],
  [
    'dashboard/organisms/release-provider-matrix/ReleaseFilterDropdown.tsx',
    'dashboard-releases-releasefilterdropdown--keyboard-focus',
  ],
  [
    'dashboard/organisms/release-provider-matrix/ReleaseFilterDropdown.stories.tsx',
    'dashboard-releases-releasefilterdropdown--keyboard-focus',
  ],
  [
    'dashboard/organisms/SettingsTouringSection.tsx',
    'dashboard-organisms-settingstouringsection-states--partial',
  ],
  [
    'dashboard/organisms/releases/cells/AvailabilityCell.stories.tsx',
    'features-dashboard-organisms-releases-cells-availabilitycell--offline',
  ],
  [
    'dashboard/organisms/onboarding/OnboardingHandleStep.tsx',
    'features-dashboard-organisms-onboarding-onboardinghandlestep--default',
  ],
  [
    'dashboard/organisms/socials-form/VerificationModal.tsx',
    'dashboard-organisms-socialsform-verificationmodal--error-dns-not-found',
  ],
  [
    'dashboard/tasks/TaskDescriptionHelper.tsx',
    'features-dashboard-tasks-taskdescriptionhelper-states--long-content-bullets',
  ],
  [
    'demo/DemoVideoPlayer.stories.tsx',
    'features-demo-demovideoplayer--empty-no-video-url',
  ],
  [
    'demo/ProductDemoCarousel.tsx',
    'features-demo-productdemocarousel--rtl-carousel',
  ],
  [
    'home/HeroSpotifyResults.states.stories.tsx',
    'marketing-sections-herospotifyresults-states--long-content-name',
  ],
  [
    'home/HeroSpotifyResults.stories.tsx',
    'marketing-sections-herospotifyresults--results',
  ],
  [
    'home/HeroSpotifyResults.tsx',
    'marketing-sections-herospotifyresults--results',
  ],
  [
    'home/HeroSpotifySearch.states.stories.tsx',
    'marketing-sections-herospotifysearch-states--long-content-name',
  ],
  ['landing/VoiceDemoVisual.tsx', 'marketing-landing-voicedemovisual--playing'],
  [
    'library-share/LibraryShareAssetLayouts.tsx',
    'features-libraryshare-libraryshareassetlayouts--empty',
  ],
  [
    'library-share/LibraryShareDropSurface.states.stories.tsx',
    'public-routes-librarysharedrop-states--expired',
  ],
  [
    'library-share/LibraryShareDropSurface.tsx',
    'public-routes-librarysharedrop-states--expired',
  ],
  [
    'onboarding/OnboardingMessageRecoveryRow.tsx',
    'features-onboarding-message-recovery-row--retry-after-wait',
  ],
  [
    'onboarding/OnboardingMessageRecoveryRow.stories.tsx',
    'features-onboarding-message-recovery-row--retry-after-wait',
  ],
];
// Stories outside components/features, keyed by repository path.
const pageStories = [
  [
    'apps/web/components/molecules/filters/TableFilterDropdown.tsx',
    'molecules-filters-tablefilterdropdown--keyboard-focus',
  ],
  [
    'apps/web/components/molecules/filters/TableFilterDropdown.stories.tsx',
    'molecules-filters-tablefilterdropdown--keyboard-focus',
  ],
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
];
const storyRoutes = new Map(
  [
    ...stories.map(([file, id]) => [
      `apps/web/components/features/${file}`,
      id,
    ]),
    ...pageStories,
  ].map(([file, id]) => [file, `/iframe.html?id=${id}&viewMode=story`])
);

// The populated usage chart renders the shared neutral delta.
storyRoutes.set(
  'apps/web/lib/design/metric-tone.ts',
  storyRoutes.get('apps/web/components/features/admin/MetricsChart.tsx')
);

for (const [file, route] of interactionStoryRoutes)
  storyRoutes.set(file, route);

const companyOverviewRoute =
  '/iframe.html?id=features-admin-hud-ovieceooverview--default&viewMode=story';
for (const file of [
  'components/features/admin/hud/OvieCeoOverview.stories.tsx',
  'lib/ovie/company-operations.ts',
]) {
  storyRoutes.set(`apps/web/${file}`, companyOverviewRoute);
}

storyRoutes.set(
  'apps/web/lib/queries/useOvieListsQuery.ts',
  '/iframe.html?id=features-admin-lists-ovielistworkspace--members-and-suggestions&viewMode=story'
);

const inboxRoute =
  '/iframe.html?id=features-admin-hud-ovieinbox--full-queue&viewMode=story';
registerDesignReviewInboxStoryRoutes(storyRoutes);

for (const file of [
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
]) {
  storyRoutes.set(`apps/web/${file}`, inboxRoute);
}

// The buyer-check contract and its digest feed the screenshot-backed Inbox card.
const buyerCheckRoute =
  '/iframe.html?id=features-admin-hud-ovieinbox--buyer-check&viewMode=story';
for (const file of [
  'lib/ovie/summer-card-digest.ts',
  'lib/ovie/summer-cards.ts',
]) {
  storyRoutes.set(`apps/web/${file}`, buyerCheckRoute);
}

// JOV-16727: the design candidate state shows the frame-first image pair.
const designCandidateRoute =
  '/iframe.html?id=features-admin-decisioncard--design-candidate&viewMode=story';
for (const file of [
  'components/features/admin/decision-card/DecisionCard.stories.tsx',
  'components/features/admin/decision-card/DecisionCard.tsx',
  'components/features/admin/decision-card/fixtures.ts',
  'lib/ovie/decision-card-view.ts',
]) {
  storyRoutes.set(`apps/web/${file}`, designCandidateRoute);
}

// Reuse the exact stories that paint the audience actions and share states.
const audienceAndLibraryStories = [
  [
    'dashboard/organisms/dashboard-audience-table/audience-actions',
    'dashboard-audience-audienceactions--contact-actions',
  ],
  [
    'dashboard/organisms/dashboard-audience-table/cells/AudienceActionCell',
    'dashboard-organisms-dashboardaudiencetable-cells-audienceactioncell--messageable',
  ],
  [
    'dashboard/organisms/dashboard-audience-table/cells/AudienceActionCell.states',
    'dashboard-organisms-dashboardaudiencetable-cells-audienceactioncell-states--long-content-display-name',
  ],
  [
    'library-asset-share/LibraryAssetSharePanel',
    'features-library-libraryassetsharepanel--private-actions',
  ],
  [
    'library-asset-share/LibraryAssetSharePanel.states',
    'features-library-libraryassetsharepanel-states--error-link-unavailable',
  ],
  [
    'library-asset-share/LibraryAssetShareSurface',
    'public-routes-libraryassetprivateshare--web-194-private-release',
  ],
  [
    'library-share/LibraryShareDropCreator',
    'library-librarysharedropcreator--link-ready',
  ],
];

for (const [file, id] of audienceAndLibraryStories) {
  const route = `/iframe.html?id=${id}&viewMode=story`;
  storyRoutes.set(`apps/web/components/features/${file}.stories.tsx`, route);
  if (!file.endsWith('.states')) {
    storyRoutes.set(`apps/web/components/features/${file}.tsx`, route);
  }
}

// This responsive story renders the actual money, release and loading charts.
const chartConsumersRoute =
  '/iframe.html?id=ui-charts-consumers--chart-states&viewMode=story';
for (const file of [
  'apps/web/app/app/money/MoneyTrendChart.tsx',
  'apps/web/components/features/dashboard/organisms/release-provider-matrix/shell-releases/ReleaseClicksSparkline.tsx',
  'apps/web/components/features/dashboard/ChartConsumers.stories.tsx',
  'apps/web/components/molecules/ContentChartState.tsx',
  'packages/ui/charts/line-chart.stories.tsx',
  'packages/ui/charts/line-chart.tsx',
]) {
  storyRoutes.set(file, chartConsumersRoute);
}

const faceApprovalTaskStory =
  '/iframe.html?id=features-dashboard-release-tasks-releasetaskrow--face-approval-review&viewMode=story';
for (const file of [
  'apps/web/lib/release-tasks/default-template.ts',
  'apps/web/components/features/dashboard/release-tasks/ReleaseTaskRow.stories.tsx',
]) {
  storyRoutes.set(file, faceApprovalTaskStory);
}

registerGrowthStoryRoutes(storyRoutes);
registerCertStateStoryRoutes(storyRoutes);
registerAdminContactsStoryRoutes(storyRoutes);

// Costs is operator-only. Capture the actual ledger with synthetic readings.
const companyBurnRoute =
  '/iframe.html?id=admin-costs-company-burn-ledger--with-alerts&viewMode=story';
for (const file of [
  'apps/web/components/features/admin/CompanyBurnLedger.stories.tsx',
  'apps/web/app/app/(shell)/admin/costs/CompanyBurnLedger.tsx',
  'apps/web/app/app/(shell)/admin/costs/CostToDeliver.tsx',
  'apps/web/app/app/(shell)/admin/costs/page.tsx',
  'apps/web/lib/ovie/cost-ledger/company-burn.server.ts',
  'apps/web/lib/ovie/cost-ledger/company-burn.ts',
  'apps/web/lib/ovie/cost-ledger/provider-delivery.fixture.ts',
  'apps/web/lib/ovie/cost-ledger/provider-delivery.ts',
]) {
  storyRoutes.set(file, companyBurnRoute);
}

// Capture the shortcut catalog and the dock control that consumes its hint.
storyRoutes.set(
  'apps/web/lib/keyboard-shortcuts.ts',
  '/iframe.html?id=organisms-keyboardshortcutssheet--default&viewMode=story'
);
for (const file of [
  'apps/web/lib/shortcuts.ts',
  'apps/web/components/shell/AudioBar.tsx',
  'apps/web/components/shell/AudioBar.stories.tsx',
]) {
  storyRoutes.set(
    file,
    '/iframe.html?id=shell-audiobar--volume&viewMode=story'
  );
}

storyRoutes.set(
  'apps/web/lib/queries/usePipelineBottleneckQuery.ts',
  '/iframe.html?id=features-home-pipelinebottleneckbanner--state-transitions&viewMode=story'
);

const documentsWorkspace = 'apps/web/app/app/(shell)/library/';
const documentsStory =
  '/iframe.html?id=app-library-release-document-attachment';
for (const file of [
  'DocumentHeaderMetadata.tsx',
  'DocumentReleasePicker.tsx',
]) {
  storyRoutes.set(
    `${documentsWorkspace}${file}`,
    `${documentsStory}--attached-draft&viewMode=story`
  );
}
for (const file of [
  'ReleaseDocumentsPanel.tsx',
  'WorkInspectorDocumentsAndActivity.tsx',
]) {
  storyRoutes.set(
    `${documentsWorkspace}${file}`,
    `${documentsStory}--release-inspector&viewMode=story`
  );
}

export function storyCaptureRoute(file) {
  return storyRoutes.get(file);
}

export function captureStoryId(route) {
  return /^\/iframe\.html\?id=([a-z0-9-]+)&viewMode=story$/.exec(route)?.[1];
}

export async function startCaptureStorybook(
  routes,
  { discover = false, managed = false } = {}
) {
  const ids = routes.map(captureStoryId).filter(Boolean);
  if (ids.length === 0 && !discover) return null;
  const origin = 'http://127.0.0.1:6016';
  const server = spawn(
    'pnpm',
    [
      '--filter',
      '@jovie/web',
      'exec',
      'storybook',
      'dev',
      '--host',
      '127.0.0.1',
      '-p',
      '6016',
      '--exact-port',
      '--no-open',
      '--ci',
    ],
    {
      detached: !managed,
      stdio: ['ignore', 'inherit', 'inherit'],
    }
  );
  let startError;
  server.once('error', error => {
    startError = error;
  });
  function stop() {
    if (!server.pid || server.exitCode !== null || server.signalCode !== null)
      return;
    try {
      process.kill(managed ? server.pid : -server.pid, 'SIGTERM');
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  }
  try {
    for (let attempt = 0; attempt < 90; attempt += 1) {
      if (startError) throw startError;
      if (server.exitCode !== null || server.signalCode !== null)
        throw new Error('Capture Storybook exited before it was ready');
      const index = await fetch(`${origin}/index.json`, {
        signal: AbortSignal.timeout(10_000),
      })
        .then(response => (response.ok ? response.json() : null))
        .catch(() => null);
      if (index) {
        const { entries } = index;
        for (const id of ids) {
          if (entries?.[id]?.type !== 'story')
            throw new Error(`Capture Storybook is missing story ${id}`);
        }
        return { origin, stop, entries };
      }
      await delay(2_000);
    }
    throw new Error('Capture Storybook did not become ready');
  } catch (error) {
    stop();
    throw error;
  }
}

export async function watchCaptureStory(page, storyId) {
  await page.addInitScript(id => {
    const state = { rendered: false, error: null };
    globalThis.__jovieVisualStory = state;
    const setup = () => {
      const channel = globalThis.__STORYBOOK_ADDONS_CHANNEL__;
      if (!channel) {
        setTimeout(setup, 5);
        return;
      }
      channel.on('storyRendered', renderedId => {
        state.rendered = renderedId === id;
      });
      for (const event of [
        'storyMissing',
        'storyErrored',
        'storyThrewException',
        'playFunctionThrewException',
        'unhandledErrorsWhilePlaying',
      ]) {
        channel.on(event, payload => {
          state.error = payload?.message ?? payload?.description ?? event;
        });
      }
    };
    setup();
  }, storyId);
}

export async function assertCapturedStory(page, storyId, timeout) {
  const handle = await page.waitForFunction(
    () => {
      const state = globalThis.__jovieVisualStory;
      return state?.rendered || state?.error ? state : null;
    },
    null,
    { timeout }
  );
  const state = await handle.jsonValue();
  if (state.error) throw new Error(`Story ${storyId}: ${state.error}`);
  // Modal stories paint into a portal outside the Storybook root.
  await page
    .locator('#storybook-root > :visible, [role="dialog"]:visible')
    .first()
    .waitFor({ timeout });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

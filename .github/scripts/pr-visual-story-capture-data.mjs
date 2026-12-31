/**
 * Story capture table: the file -> Storybook story map the Rendered UI
 * lane reads. Kept beside (not inside) the capture runner so the runner
 * stays under the company size-500 cap as entries are added.
 */
export const stories = [
  [
    'library-asset-share/LibraryAssetPublicShareSurface.stories.tsx',
    'public-routes-libraryassetpublicshare--web-058-public-release',
  ],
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
  [
    'opportunity-inbox/ReleaseDraftInboxCard.tsx',
    'features-opportunity-inbox-release-draft-card--held-broken-link',
  ],
  [
    'opportunity-inbox/ReleaseDraftInboxCard.stories.tsx',
    'features-opportunity-inbox-release-draft-card--held-broken-link',
  ],
  [
    'opportunity-inbox/ReleaseDraftInboxSection.tsx',
    'features-opportunity-inbox-release-drafts-section--mixed',
  ],
  [
    'opportunity-inbox/ReleaseDraftInboxSection.stories.tsx',
    'features-opportunity-inbox-release-drafts-section--mixed',
  ],
  [
    'opportunity-inbox/release-draft-inbox-fixtures.ts',
    'features-opportunity-inbox-release-drafts-section--mixed',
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
    'dashboard/organisms/SettingsAnalyticsSection.tsx',
    'dashboard-settings-settingsanalyticssection--default',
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
  // The founder demo opens on its first scene and loads the fan scene later.
  [
    'demo/FounderDemoRecordingSurface.tsx',
    'features-demo-founderdemorecordingsurface--default',
  ],
  [
    'dashboard/tasks/TaskDataTable.tsx',
    'dashboard-tasks-taskdatatable--multiline-task-rows',
  ],
  [
    'dashboard/tasks/TaskDescriptionHelper.tsx',
    'features-dashboard-tasks-taskdescriptionhelper-states--long-content-bullets',
  ],
  // JOV-16765: the page body renders without its retired flag.
  ['demo/DemoVideoPage.tsx', 'features-demo-demovideopage--default'],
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
  [
    'home/claim-handle/ClaimHandleForm.tsx',
    'marketing-forms-claimhandleform--hero',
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
export const pageStories = [
  // The live room is privacy locked. Render its sending state with fixture data.
  [
    'apps/web/app/app/(shell)/admin/room/page.tsx',
    'features-agentroom-agentroom--choose-recipient',
  ],
  [
    'apps/web/app/app/(shell)/admin/room/RoomComposer.tsx',
    'features-agentroom-agentroom--choose-recipient',
  ],
  // The legacy public grant lands on the keyed preview. A revoked token
  // renders the private route's unavailable page before any preview.
  [
    'apps/web/app/p/[token]/release-access.tsx',
    'public-routes-libraryassetpublicshare--legacy-merch-grant',
  ],
  [
    'apps/web/app/p/[token]/page.tsx',
    'public-routes-libraryassetprivateshare--revoked-merch-grant',
  ],
  // Release draft inbox (JOV-17922): the hold steps and lazy section render the card.
  [
    'apps/web/app/app/(shell)/ReleaseDraftInboxSectionLazy.tsx',
    'features-opportunity-inbox-release-drafts-section--mixed',
  ],
  [
    'apps/web/lib/approvals/release-draft-item.ts',
    'features-opportunity-inbox-release-draft-card--held-broken-link',
  ],
  [
    'apps/web/lib/approvals/release-draft-steps.ts',
    'features-opportunity-inbox-release-draft-card--held-broken-link',
  ],
  // The analytics settings page reads its self-visit filter from usePlanGate.
  [
    'apps/web/app/app/(shell)/settings/analytics/page.tsx',
    'dashboard-settings-settingsanalyticssection--default',
  ],
  [
    'apps/web/lib/queries/usePlanGate.ts',
    'dashboard-settings-settingsanalyticssection--default',
  ],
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
  [
    'apps/web/.storybook/stories/shipping/ShippingRegistry.stories.tsx',
    'admin-shipping-shippingregistry--populated',
  ],
  [
    'apps/web/lib/ovie/shipping-registry/refresh-schedule.ts',
    'admin-shipping-shippingregistry--populated',
  ],
  // Ovie privacy lock blocks `/app/ov/playlists`; staff draft UI ships in Storybook.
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
  [
    'apps/web/lib/playlist-drafts/drafts.server.ts',
    'admin-playlist-drafts--populated',
  ],
  [
    'apps/web/.storybook/stories/playlist-drafts/staff.stories.tsx',
    'admin-playlist-drafts--populated',
  ],
  [
    'apps/web/lib/playlist-drafts/document.ts',
    'playlists-private-draft--populated',
  ],
  [
    'apps/web/.storybook/stories/playlist-drafts/document.stories.tsx',
    'playlists-private-draft--populated',
  ],
  [
    'apps/web/.storybook/stories/playlist-drafts/drawer.stories.tsx',
    'playlists-submission-preview--populated',
  ],
];

/**
 * State-story routes for the certification consumer PRs (TIM-87 / JOVI-82).
 *
 * Registered here, in one table, so two consumers never edit the same rows at
 * once. Paths are relative to `apps/web/components/features/`, like `stories`.
 *
 * `unlandedStories` names the story id each entry does not yet derive from a
 * file on `main`, with the pull request that adds it. A mapping leaves that
 * list the moment its story file lands, and
 * `pr-visual-story-capture-registration.test.mjs` fails if a record outlives
 * its story so the allowance can never silently widen.
 */
export const certConsumerStories = [
  // 28587: the dev specimen's composed and long-content states.
  [
    'dev/NoirIonSpecimen.stories.tsx',
    'design-system-noir-ion-specimen--long-content',
  ],
  ['dev/NoirIonSpecimen.tsx', 'design-system-noir-ion-specimen--long-content'],

  // 28609: release, claim and consent surfaces.
  [
    'release/AudioWaveformEditor.states.stories.tsx',
    'features-release-audiowaveformeditor-states--partial-snippet',
  ],
  [
    'release/AudioWaveformEditor.tsx',
    'features-release-audiowaveformeditor-states--partial-snippet',
  ],
  [
    'release/audio-waveform-geometry.ts',
    'features-release-audiowaveformeditor-states--partial-snippet',
  ],
  [
    'release/ReleaseAudioAssetPanel.states.stories.tsx',
    'features-release-releaseaudioassetpanel-states--partial-attached-audio',
  ],
  [
    'release/ReleaseCreditsDialog.states.stories.tsx',
    'release-releasecreditsdialog-states--long-content-credits',
  ],
  [
    'release/ReleaseCreditsDialog.tsx',
    'release-releasecreditsdialog-states--long-content-credits',
  ],
  [
    'smart-links/SmartLinkClaimView.states.stories.tsx',
    'features-smartlinks-smartlinkclaimview-states--long-content-names',
  ],
  [
    'tracking/ConsentBanner.states.stories.tsx',
    'tracking-consentbanner-states--long-content-page',
  ],
  [
    'tracking/ConsentBanner.tsx',
    'tracking-consentbanner-states--long-content-page',
  ],

  // 28610: the shared view surfaces.
  [
    'views/DashboardsTable.states.stories.tsx',
    'features-views-dashboardstable-states--long-content-rows',
  ],
  [
    'views/SaveViewAction.states.stories.tsx',
    'features-views-saveviewaction-states--long-content-toolbar',
  ],
  [
    'views/SharedViewPage.states.stories.tsx',
    'features-views-sharedviewpage-states--long-content-title',
  ],
  [
    'views/ViewAnalytics.states.stories.tsx',
    'features-views-viewsignupcard-states--long-content-context',
  ],
  [
    'views/ViewRenderer.states.stories.tsx',
    'features-views-viewrenderer-states--long-content-blocks',
  ],
  [
    'views/ViewRenderer.tsx',
    'features-views-viewrenderer-states--long-content-blocks',
  ],
  [
    'views/ViewTable.states.stories.tsx',
    'features-views-viewtable-states--long-content-cells',
  ],

  // 28692 / TIM-162: the two keyboard stories carrying the filter focus diff.
  [
    'dashboard/organisms/DashboardAudienceClient.stories.tsx',
    'dashboard-organisms-dashboardaudienceclient--keyboard-segments',
  ],

  // JOV-17843: the linked release panel with its message, retry and close.
  [
    'dashboard/tasks/TaskReleasePanel.stories.tsx',
    'features-dashboard-tasks-taskreleasepanel--error-loading-release',
  ],
  [
    'dashboard/tasks/TaskReleasePanel.tsx',
    'features-dashboard-tasks-taskreleasepanel--error-loading-release',
  ],

  // JOV-17988: 80 open tasks folded across old releases on the Tasks page.
  [
    'dashboard/tasks/TasksPageClient.stories.tsx',
    'features-dashboard-tasks-taskspageclient--eighty-open-across-old-releases',
  ],

  // JOV-17988: the toolbar with a four-digit open count beside its actions.
  [
    'dashboard/tasks/TaskWorkspaceHeaderBar.states.stories.tsx',
    'features-dashboard-tasks-taskworkspaceheaderbar-states--long-content-large-count',
  ],
];

/** Story ids in {@link certConsumerStories} whose file is not on `main` yet. */
export const unlandedStories = {
  'design-system-noir-ion-specimen--long-content': '#28587',
  'features-release-audiowaveformeditor-states--partial-snippet': '#28609',
  'features-release-releaseaudioassetpanel-states--partial-attached-audio':
    '#28609',
  'release-releasecreditsdialog-states--long-content-credits': '#28609',
  'features-smartlinks-smartlinkclaimview-states--long-content-names': '#28609',
  'tracking-consentbanner-states--long-content-page': '#28609',
  'dashboard-organisms-dashboardaudienceclient--keyboard-segments': '#28692',
};

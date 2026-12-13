export const SETTINGS_AUDIENCE_CAPTURE_ROUTE =
  '/renders/surfaces/settings-audience';
export const SETTINGS_CONNECTORS_CAPTURE_ROUTE =
  '/renders/surfaces/settings-connectors';

// File sets for the app components the PR visual capture renders with
// explicit fixture state through /renders/surfaces/[surface]
// (lib/screen-cert/app-render-surfaces.ts). Each set routes to its surface;
// a change to the shared registry routes to every surface.
export const CHAT_TOOL_RESULT_CAPTURE_FILES = new Set([
  'apps/web/components/jovie/components/ChatOpsDataCard.stories.tsx',
  'apps/web/components/jovie/components/ChatOpsDataCard.tsx',
  'apps/web/components/jovie/tool-ui.stories.tsx',
  'apps/web/components/jovie/tool-ui.tsx',
  'apps/web/lib/chat/markdoc.ts',
  'apps/web/lib/chat/tool-events.ts',
  'apps/web/lib/chat/tool-output-cap.ts',
  'apps/web/lib/chat/tool-ui-registry.ts',
  'apps/web/lib/markdown/streamdown-config.ts',
  'apps/web/lib/merch/design-preview.ts',
  'apps/web/lib/ovie/ops-card.ts',
  'apps/web/lib/ovie/summer-chart-cards.server.ts',
  'apps/web/lib/ovie/summer-chart-cards.ts',
  'apps/web/lib/screen-cert/ChatToolResultRenderFixture.tsx',
]);
export const HOME_SURVEY_CAPTURE_FILES = new Set([
  '.github/scripts/pr-visual-capture-home-survey.mjs',
  'apps/web/app/app/(shell)/OpportunityInboxRoute.tsx',
  'apps/web/components/features/dashboard/organisms/LiquidGlassMenu.tsx',
  'apps/web/components/features/opportunity-inbox/HomeSetupComplete.tsx',
  'apps/web/components/features/opportunity-inbox/OpportunityInboxEmptyState.tsx',
  'apps/web/components/features/opportunity-inbox/OpportunityInboxPageClient.tsx',
  'apps/web/components/features/opportunity-inbox/OpportunityInboxPageClient.survey.stories.tsx',
  'apps/web/lib/screen-cert/HomeSurveyRenderFixture.tsx',
]);
// The catalog's Link column paints the share cell, and share-targets picks
// the link it shows (the fixture's released row shows its smart link).
export const LIBRARY_CATALOG_CAPTURE_FILES = new Set([
  'apps/web/components/features/library-asset-share/LibraryAssetShareUrlCell.tsx',
  'apps/web/components/features/library/library-catalog-columns.tsx',
  'apps/web/lib/library/share-targets.ts',
  'apps/web/lib/screen-cert/LibraryCatalogRenderFixture.tsx',
]);
export const METADATA_AGENT_CAPTURE_FILES = new Set([
  'apps/web/components/features/dashboard/release-tasks/MetadataAgentPanel.tsx',
  'apps/web/lib/screen-cert/MetadataAgentRenderFixture.tsx',
]);
// The fixture composes the route's section, loaded row and reserved row.
export const REFERRAL_LINK_CAPTURE_FILES = new Set([
  'apps/web/app/app/(shell)/settings/referral/ReferralCodeCopyClient.tsx',
  'apps/web/app/app/(shell)/settings/referral/ReferralLinkRow.tsx',
  'apps/web/app/app/(shell)/settings/referral/ReferralLinkRowView.tsx',
  'apps/web/app/app/(shell)/settings/referral/page.tsx',
  'apps/web/lib/screen-cert/ReferralLinkRenderFixture.tsx',
]);
// Settings → Integrations: actual ConnectorsClient + ConnectorCard with an
// available Connect path and a deployment_setup unavailable bundle.
export const SETTINGS_CONNECTORS_CAPTURE_FILES = new Set([
  'apps/web/app/app/(shell)/settings/connectors/ConnectorsClient.tsx',
  'apps/web/components/features/connectors/ConnectorCard.tsx',
  'apps/web/lib/connectors/registry.ts',
  'apps/web/lib/screen-cert/SettingsConnectorsRenderFixture.tsx',
]);
// Settings → Audience: pixel tracking section with plan gate and platforms.
export const SETTINGS_AUDIENCE_CAPTURE_FILES = new Set([
  'apps/web/components/features/dashboard/organisms/SettingsAdPixelsPlatforms.stories.tsx',
  'apps/web/components/features/dashboard/organisms/SettingsAdPixelsPlatforms.tsx',
  'apps/web/components/features/dashboard/organisms/SettingsAdPixelsSection.stories.tsx',
  'apps/web/components/features/dashboard/organisms/SettingsAdPixelsSection.tsx',
  'apps/web/components/features/dashboard/organisms/useSettingsAdPixelsAccess.ts',
  'apps/web/components/molecules/settings/SettingsPlanGateLabel.tsx',
  'apps/web/lib/screen-cert/SettingsAudienceRenderFixture.tsx',
]);
export const APP_FIXTURE_SHARED_FILES = new Set([
  'apps/web/app/(dynamic)/renders/surfaces/[surface]/page.tsx',
  'apps/web/app/(marketing)/renders/surfaces/[surface]/page.tsx',
  'apps/web/lib/screen-cert/AppRenderSurface.tsx',
  'apps/web/lib/screen-cert/app-render-surfaces.ts',
]);

export const RELEASE_ASSIGNEE_CAPTURE_FILES = new Set([
  'apps/web/app/(marketing)/renders/surfaces/external-task-assignee/page.tsx',
  'apps/web/components/features/dashboard/release-tasks/ReleaseTaskAssigneeBadge.stories.tsx',
  'apps/web/components/features/dashboard/release-tasks/ReleaseTaskAssigneeBadge.tsx',
  'apps/web/lib/release-tasks/types.ts',
  'apps/web/lib/screen-cert/ExternalAssigneeRenderFixture.tsx',
]);

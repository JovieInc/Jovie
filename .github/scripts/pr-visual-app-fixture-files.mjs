// File sets for the app components the PR visual capture renders with
// explicit fixture state through /renders/surfaces/[surface]
// (lib/screen-cert/app-render-surfaces.ts). Each set routes to its surface;
// a change to the shared registry routes to every surface.
export const HOME_SURVEY_CAPTURE_FILES = new Set([
  '.github/scripts/pr-visual-capture-home-survey.mjs',
  'apps/web/app/app/(shell)/OpportunityInboxRoute.tsx',
  'apps/web/components/features/opportunity-inbox/OpportunityInboxPageClient.tsx',
  'apps/web/components/features/opportunity-inbox/OpportunityInboxPageClient.survey.stories.tsx',
  'apps/web/lib/screen-cert/HomeSurveyRenderFixture.tsx',
]);
export const LIBRARY_CATALOG_CAPTURE_FILES = new Set([
  'apps/web/components/organisms/table/atoms/AppTableCellContent.tsx',
  'apps/web/components/organisms/table/atoms/AppTableCellContent.stories.tsx',
  'apps/web/components/organisms/table/atoms/app-table-row.ts',
  'apps/web/components/features/dashboard/organisms/release-provider-matrix/components/TrackRow.tsx',
  'apps/web/components/features/dashboard/organisms/release-provider-matrix/components/TrackRow.stories.tsx',
  'apps/web/components/features/dashboard/organisms/release-provider-matrix/components/TrackRow.states.stories.tsx',
  'apps/web/components/features/dashboard/organisms/release-provider-matrix/shell-releases/ShellReleaseRow.tsx',
  'apps/web/components/features/dashboard/organisms/release-provider-matrix/shell-releases/ShellReleaseRow.stories.tsx',
  'apps/web/components/features/library/library-catalog-columns.tsx',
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
export const APP_FIXTURE_SHARED_FILES = new Set([
  'apps/web/app/(dynamic)/renders/surfaces/[surface]/page.tsx',
  'apps/web/app/(marketing)/renders/surfaces/[surface]/page.tsx',
  'apps/web/lib/screen-cert/AppRenderSurface.tsx',
  'apps/web/lib/screen-cert/app-render-surfaces.ts',
]);

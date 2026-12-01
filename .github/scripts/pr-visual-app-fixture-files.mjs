// File sets for the app components the PR visual capture renders with
// explicit fixture state through /renders/surfaces/[surface]
// (lib/screen-cert/app-render-surfaces.ts). Each set routes to its surface;
// a change to the shared registry routes to every surface.
export const HOME_SURVEY_CAPTURE_FILES = new Set([
  'apps/web/app/app/(shell)/OpportunityInboxRoute.tsx',
  'apps/web/components/features/opportunity-inbox/OpportunityInboxPageClient.tsx',
  'apps/web/components/features/opportunity-inbox/OpportunityInboxPageClient.survey.stories.tsx',
  'apps/web/lib/screen-cert/HomeSurveyRenderFixture.tsx',
]);
export const LIBRARY_CATALOG_CAPTURE_FILES = new Set([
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
export const FLEET_AGENTS_CAPTURE_ROUTE = '/renders/surfaces/fleet-agents';
export const FLEET_AGENTS_CAPTURE_FILES = new Set([
  'apps/web/app/app/(shell)/admin/agents/page.tsx',
  'apps/web/app/app/(shell)/admin/operations/page.tsx',
  'apps/web/app/app/(shell)/admin/system/page.tsx',
  'apps/web/components/features/admin/fleet-agents/FleetAgentRail.stories.tsx',
  'apps/web/components/features/admin/fleet-agents/FleetAgentRail.tsx',
  'apps/web/components/features/admin/fleet-agents/OvieFleetAgentsWorkspace.stories.tsx',
  'apps/web/components/features/admin/fleet-agents/OvieFleetAgentsWorkspace.tsx',
  'apps/web/lib/ovie/fleet-agents.ts',
  'apps/web/lib/screen-cert/FleetAgentsRenderFixture.tsx',
]);
export const APP_FIXTURE_SHARED_FILES = new Set([
  'apps/web/app/(dynamic)/renders/surfaces/[surface]/page.tsx',
  'apps/web/app/(marketing)/renders/surfaces/[surface]/page.tsx',
  'apps/web/lib/screen-cert/AppRenderSurface.tsx',
  'apps/web/lib/screen-cert/app-render-surfaces.ts',
]);

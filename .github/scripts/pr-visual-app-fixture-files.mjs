import { PRESENCE_CONNECTIONS_CAPTURE_ROUTE } from './pr-visual-presence-route.mjs';
import {
  LIBRARY_DOCUMENTS_CAPTURE_ROUTE,
  LIBRARY_WORK_CAPTURE_ROUTE,
} from './pr-visual-work-capture.mjs';

export const SETTINGS_CONNECTORS_CAPTURE_ROUTE =
  '/renders/surfaces/settings-connectors';
export const REFERRAL_LINK_CAPTURE_ROUTE = '/renders/surfaces/referral-link';
export const METADATA_AGENT_CAPTURE_ROUTE = '/renders/surfaces/metadata-agent';
export const LIBRARY_CATALOG_CAPTURE_ROUTE =
  '/renders/surfaces/library-catalog';
export const HOME_SURVEY_CAPTURE_ROUTE = '/renders/surfaces/home-survey';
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
const APP_FIXTURE_SHARED_FILES = new Set([
  'apps/web/app/(dynamic)/renders/surfaces/[surface]/page.tsx',
  'apps/web/app/(marketing)/renders/surfaces/[surface]/page.tsx',
  'apps/web/lib/screen-cert/AppRenderSurface.tsx',
  'apps/web/lib/screen-cert/app-render-surfaces.ts',
]);

export const LIBRARY_DOCUMENT_HISTORY_CAPTURE_ROUTE =
  '/renders/surfaces/library-document-history';
const LIBRARY_DOCUMENT_HISTORY_CAPTURE_FILES = new Set([
  '.github/scripts/pr-visual-capture-document-history.mjs',
  'apps/web/app/api/library/documents/[id]/history/route.ts',
  'apps/web/app/app/(shell)/library/CreatorDocumentEvidenceFields.tsx',
  'apps/web/app/app/(shell)/library/CreatorDocumentHistory.tsx',
  'apps/web/app/app/(shell)/library/CreatorDocumentsWorkspace.tsx',
  'apps/web/components/organisms/RichTextEditor.tsx',
  'apps/web/components/atoms/table-action-menu/TableActionMenu.tsx',
  'apps/web/components/atoms/table-action-menu/types.ts',
  'apps/web/components/molecules/drawer-header/DrawerHeaderActions.tsx',
  'apps/web/lib/creator-documents/types.ts',
  'apps/web/lib/db/creator-documents/history.ts',
  'apps/web/lib/db/creator-documents/store.ts',
  'apps/web/lib/db/schema/creator-documents.ts',
  'apps/web/lib/screen-cert/LibraryDocumentHistoryRenderFixture.tsx',
]);

/** @type {[Set<string>, string]} */
export const LIBRARY_DOCUMENT_HISTORY_CAPTURE = [
  LIBRARY_DOCUMENT_HISTORY_CAPTURE_FILES,
  LIBRARY_DOCUMENT_HISTORY_CAPTURE_ROUTE,
];

export function routeSharedAppFixtures(file, routes) {
  if (!APP_FIXTURE_SHARED_FILES.has(file)) return false;
  for (const route of [
    HOME_SURVEY_CAPTURE_ROUTE,
    LIBRARY_CATALOG_CAPTURE_ROUTE,
    LIBRARY_DOCUMENT_HISTORY_CAPTURE_ROUTE,
    METADATA_AGENT_CAPTURE_ROUTE,
    REFERRAL_LINK_CAPTURE_ROUTE,
    SETTINGS_CONNECTORS_CAPTURE_ROUTE,
    LIBRARY_DOCUMENTS_CAPTURE_ROUTE,
    LIBRARY_WORK_CAPTURE_ROUTE,
    PRESENCE_CONNECTIONS_CAPTURE_ROUTE,
  ])
    routes.add(route);
  return true;
}

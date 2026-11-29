// File sets for the app components the PR visual capture renders with
// explicit fixture state through /renders/surfaces/[surface]
// (lib/screen-cert/app-render-surfaces.ts). Each set routes to its surface;
// a change to the shared registry routes to every surface.
export const LIBRARY_CATALOG_CAPTURE_FILES = new Set([
  'apps/web/components/features/library/library-catalog-columns.tsx',
  'apps/web/lib/screen-cert/LibraryCatalogRenderFixture.tsx',
]);
export const METADATA_AGENT_CAPTURE_FILES = new Set([
  'apps/web/components/features/dashboard/release-tasks/MetadataAgentPanel.tsx',
  'apps/web/lib/screen-cert/MetadataAgentRenderFixture.tsx',
]);
// Connections settings: the card, the client that lists it and the server
// availability whose copy it renders (signed-in audit IA-07, CON-01).
export const CONNECTORS_CAPTURE_FILES = new Set([
  'apps/web/app/app/(shell)/settings/connectors/ConnectorsClient.tsx',
  'apps/web/components/features/connectors/ConnectorCard.states.stories.tsx',
  'apps/web/components/features/connectors/ConnectorCard.tsx',
  'apps/web/lib/connectors/availability-copy.ts',
  'apps/web/lib/connectors/availability.server.ts',
  'apps/web/lib/screen-cert/ConnectorsRenderFixture.tsx',
]);
export const APP_FIXTURE_SHARED_FILES = new Set([
  'apps/web/lib/screen-cert/AppRenderSurface.tsx',
  'apps/web/lib/screen-cert/app-render-surfaces.ts',
]);

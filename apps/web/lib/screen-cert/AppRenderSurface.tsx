'use client';

import dynamic from 'next/dynamic';
import type { AppRenderSurfaceId } from './app-render-surfaces';

// Loaded on demand so the marketing render surfaces keep their route budget.
const DocumentEditorRenderFixture = dynamic(() =>
  import('./DocumentEditorRenderFixture').then(
    mod => mod.DocumentEditorRenderFixture
  )
);
const HomeSurveyRenderFixture = dynamic(() =>
  import('./HomeSurveyRenderFixture').then(mod => mod.HomeSurveyRenderFixture)
);
const LibraryCatalogRenderFixture = dynamic(() =>
  import('./LibraryCatalogRenderFixture').then(
    mod => mod.LibraryCatalogRenderFixture
  )
);
const LibraryWorkRenderFixture = dynamic(() =>
  import('./LibraryWorkRenderFixture').then(mod => mod.LibraryWorkRenderFixture)
);
const MetadataAgentRenderFixture = dynamic(() =>
  import('./MetadataAgentRenderFixture').then(
    mod => mod.MetadataAgentRenderFixture
  )
);

const ReferralLinkRenderFixture = dynamic(() =>
  import('./ReferralLinkRenderFixture').then(
    mod => mod.ReferralLinkRenderFixture
  )
);
const PresenceProfilesRenderFixture = dynamic(() =>
  import('./PresenceProfilesRenderFixture').then(
    mod => mod.PresenceProfilesRenderFixture
  )
);
const SettingsConnectorsRenderFixture = dynamic(() =>
  import('./SettingsConnectorsRenderFixture').then(
    mod => mod.SettingsConnectorsRenderFixture
  )
);

export function AppRenderSurface({
  surfaceId,
}: Readonly<{ surfaceId: AppRenderSurfaceId }>) {
  if (surfaceId === 'document-editor') return <DocumentEditorRenderFixture />;
  if (surfaceId === 'home-survey') return <HomeSurveyRenderFixture />;
  if (surfaceId === 'presence-connections')
    return <PresenceProfilesRenderFixture />;
  if (surfaceId === 'library-work') return <LibraryWorkRenderFixture />;
  if (surfaceId === 'library-catalog') return <LibraryCatalogRenderFixture />;
  if (surfaceId === 'metadata-agent') return <MetadataAgentRenderFixture />;
  if (surfaceId === 'settings-connectors')
    return <SettingsConnectorsRenderFixture />;
  return <ReferralLinkRenderFixture />;
}

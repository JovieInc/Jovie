'use client';

import dynamic from 'next/dynamic';
import type { AppRenderSurfaceId } from './app-render-surfaces';

// Loaded on demand so the marketing render surfaces keep their route budget.
const ChatToolResultRenderFixture = dynamic(() =>
  import('./ChatToolResultRenderFixture').then(
    mod => mod.ChatToolResultRenderFixture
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
const LibraryDocumentsRenderFixture = dynamic(() =>
  import('./LibraryDocumentsRenderFixture').then(
    mod => mod.LibraryDocumentsRenderFixture
  )
);
const ApprovedPhotosRenderFixture = dynamic(() =>
  import('./ApprovedPhotosRenderFixture').then(
    mod => mod.ApprovedPhotosRenderFixture
  )
);
const KitArtboardRenderFixture = dynamic(() =>
  import('./KitArtboardRenderFixture').then(mod => mod.KitArtboardRenderFixture)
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
const RecordingTakesRenderFixture = dynamic(() =>
  import('./RecordingTakesRenderFixture').then(
    mod => mod.RecordingTakesRenderFixture
  )
);

export function AppRenderSurface({
  surfaceId,
}: Readonly<{ surfaceId: AppRenderSurfaceId }>) {
  if (surfaceId === 'chat-tool-result') return <ChatToolResultRenderFixture />;
  if (surfaceId === 'home-survey') return <HomeSurveyRenderFixture />;
  if (surfaceId === 'presence-connections')
    return <PresenceProfilesRenderFixture />;
  if (surfaceId === 'library-approved-photos')
    return <ApprovedPhotosRenderFixture />;
  if (surfaceId === 'library-documents')
    return <LibraryDocumentsRenderFixture />;
  if (surfaceId === 'library-kit-artboard') return <KitArtboardRenderFixture />;
  if (surfaceId === 'library-work') return <LibraryWorkRenderFixture />;
  if (surfaceId === 'library-catalog') return <LibraryCatalogRenderFixture />;
  if (surfaceId === 'metadata-agent') return <MetadataAgentRenderFixture />;
  if (surfaceId === 'settings-connectors')
    return <SettingsConnectorsRenderFixture />;
  if (surfaceId === 'task-recording-takes')
    return <RecordingTakesRenderFixture />;
  return <ReferralLinkRenderFixture />;
}

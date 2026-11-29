'use client';

import dynamic from 'next/dynamic';
import type { AppRenderSurfaceId } from './app-render-surfaces';

// Loaded on demand so the marketing render surfaces keep their route budget.
const LibraryCatalogRenderFixture = dynamic(() =>
  import('./LibraryCatalogRenderFixture').then(
    mod => mod.LibraryCatalogRenderFixture
  )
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

export function AppRenderSurface({
  surfaceId,
}: Readonly<{ surfaceId: AppRenderSurfaceId }>) {
  if (surfaceId === 'library-catalog') return <LibraryCatalogRenderFixture />;
  if (surfaceId === 'metadata-agent') return <MetadataAgentRenderFixture />;
  return <ReferralLinkRenderFixture />;
}

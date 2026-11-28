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

export function AppRenderSurface({
  surfaceId,
}: Readonly<{ surfaceId: AppRenderSurfaceId }>) {
  return surfaceId === 'library-catalog' ? (
    <LibraryCatalogRenderFixture />
  ) : (
    <MetadataAgentRenderFixture />
  );
}

'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { ChatAlbumArtCard } from '@/components/jovie/components/ChatAlbumArtCard';
import type { ChatAlbumArtToolResult } from '@/components/jovie/types';
import { ALBUM_ART_OBJECT_PREFIX } from '@/lib/services/album-art/public-origin';

const result: ChatAlbumArtToolResult = {
  success: true,
  state: 'generated',
  releaseId: 'release',
  releaseTitle: 'First Light',
  artistName: 'Jovie',
  generationId: 'capture',
  hasExistingArtwork: false,
  candidates: ['Neo Pop', 'Chrome Noir'].map((styleLabel, index) => {
    const id = `candidate-${index + 1}`;
    const base = `https://album-art.example.test/${ALBUM_ART_OBJECT_PREFIX}/fixture/capture/${id}`;
    return {
      id,
      styleId: id,
      styleLabel,
      previewUrl: `${base}-preview.jpg`,
      fullResUrl: `${base}.jpg`,
    };
  }),
};

export function AlbumArtRenderFixture() {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <QueryClientProvider client={queryClient}>
      <div
        className='mx-auto w-full max-w-md px-4 py-8'
        data-testid='album-art-render-fixture'
      >
        <ChatAlbumArtCard profileId='fixture' result={result} />
      </div>
    </QueryClientProvider>
  );
}

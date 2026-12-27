'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { toast } from '@/components/feedback';

export function useYouTubeImport({
  creatorProfileId,
  youtubeConnected,
  returnTo,
}: {
  readonly creatorProfileId: string;
  readonly youtubeConnected: boolean;
  readonly returnTo: string;
}) {
  const router = useRouter();
  const [isImportingYouTube, startYouTubeImport] = useTransition();
  const handleYouTubeImport = () => {
    if (creatorProfileId === 'unavailable') return;
    if (!youtubeConnected) {
      router.push(
        `/api/connectors/youtube/authorize?creatorProfileId=${encodeURIComponent(creatorProfileId)}&returnTo=${encodeURIComponent(returnTo)}`
      );
      return;
    }

    startYouTubeImport(async () => {
      try {
        const postPage = () =>
          fetch('/api/youtube-library/sync', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ creatorProfileId, mode: 'page' }),
          });
        let response = await postPage();
        let result = (await response.json()) as {
          state?: string;
          resumable?: boolean;
          counts?: { imported?: number; discovered?: number; skipped?: number };
          error?: string;
          lastErrorUserMessage?: string;
        };
        if (!response.ok) throw new Error(result.error ?? 'Import failed');
        while (result.resumable && result.state === 'partial') {
          response = await postPage();
          result = (await response.json()) as typeof result;
          if (!response.ok) throw new Error(result.error ?? 'Import failed');
        }
        const imported = result.counts?.imported ?? 0;
        const discovered = result.counts?.discovered ?? 0;
        if (result.state === 'quota-limited') {
          toast.error(
            `YouTube quota limited after ${imported} of ${discovered} videos. Resume import later.`
          );
        } else if (result.state === 'error') {
          toast.error(
            result.lastErrorUserMessage ??
              result.error ??
              'YouTube import failed'
          );
        } else {
          toast.success(`Imported ${imported} of ${discovered} YouTube videos`);
        }
        router.refresh();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : 'YouTube import failed'
        );
      }
    });
  };
  return { isImportingYouTube, handleYouTubeImport };
}

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { trackTeleprompterFunnel } from '@/lib/teleprompter/analytics';
import { completeTeleprompterRecording } from '@/lib/teleprompter/recorder';
import {
  setTeleprompterTakeKeptClient,
  uploadTeleprompterTake,
} from '@/lib/teleprompter/takes/client';
import type { TeleprompterRecordingContext } from '@/lib/teleprompter/types';
import type { StudioTake } from './StudioTakesSheet';

export type StudioFunnel = Parameters<typeof trackTeleprompterFunnel>[1];

/** Funnel props shared by every studio event. */
export function studioFunnel(
  context: TeleprompterRecordingContext
): StudioFunnel {
  return {
    profileId: context.profileId,
    kind: context.kind,
    showcaseVariant: context.showcaseVariant,
    source: 'web_studio',
  };
}

interface UseStudioTakesOptions {
  readonly context: TeleprompterRecordingContext;
  readonly funnel: StudioFunnel;
  readonly userId: string | null | undefined;
  readonly onNotice: (notice: string) => void;
}

/**
 * Takes recorded in this studio session: each one plays back from its local
 * blob at once and uploads to the private Library in the background.
 */
export function useStudioTakes({
  context,
  funnel,
  userId,
  onNotice,
}: UseStudioTakesOptions) {
  const [takes, setTakes] = useState<StudioTake[]>([]);
  const takesRef = useRef<StudioTake[]>([]);
  const recordingsRef = useRef(new Map<string, Blob>());

  useEffect(() => {
    takesRef.current = takes;
  }, [takes]);

  // Local preview URLs live as long as the studio.
  useEffect(
    () => () => {
      for (const take of takesRef.current) URL.revokeObjectURL(take.localUrl);
    },
    []
  );

  const setStatus = useCallback(
    (takeId: string, status: StudioTake['status']) =>
      setTakes(current =>
        current.map(item => (item.id === takeId ? { ...item, status } : item))
      ),
    []
  );

  const markSaved = useCallback((localId: string, persistedId: string) => {
    setTakes(current =>
      current.map(item =>
        item.id === localId
          ? { ...item, id: persistedId, status: 'saved' }
          : item
      )
    );
  }, []);

  const saveTake = useCallback(
    async (take: StudioTake, blob: Blob) => {
      if (!userId) {
        setStatus(take.id, 'failed');
        return;
      }
      try {
        const saved = await uploadTeleprompterTake({
          blob,
          metadata: {
            durationMs: take.durationMs,
            takeNumber: take.number,
            title: context.title,
            kind: context.kind,
            source: take.source,
            ...(take.source === 'script' ? { script: context.script } : {}),
            ...(take.question ? { question: take.question } : {}),
            profileId: context.profileId,
          },
        });
        markSaved(take.id, saved.takeId);
        trackTeleprompterFunnel('teleprompter_take_saved', {
          ...funnel,
          takeSource: take.source,
          takeNumber: take.number,
          durationMs: take.durationMs,
        });
        if (take.number === 1) {
          completeTeleprompterRecording({
            ...context,
            libraryAssetId: saved.takeId,
          });
        }
      } catch (error) {
        setStatus(take.id, 'failed');
        trackTeleprompterFunnel('teleprompter_take_save_failed', {
          ...funnel,
          reason: error instanceof Error ? error.message : 'unknown',
        });
      }
    },
    [context, funnel, markSaved, setStatus, userId]
  );

  const addTake = useCallback(
    (take: StudioTake, blob: Blob) => {
      recordingsRef.current.set(take.id, blob);
      setTakes(current => [...current, take]);
      void saveTake(take, blob);
    },
    [saveTake]
  );

  const toggleKept = useCallback(
    async (takeId: string) => {
      const take = takesRef.current.find(item => item.id === takeId);
      if (!take || take.status !== 'saved') return;
      const kept = !take.kept;
      const setKept = (value: boolean) =>
        setTakes(current =>
          current.map(item =>
            item.id === takeId ? { ...item, kept: value } : item
          )
        );
      setKept(kept);
      try {
        await setTeleprompterTakeKeptClient(takeId, kept);
        if (kept) {
          trackTeleprompterFunnel('teleprompter_take_kept', {
            ...funnel,
            takeSource: take.source,
            takeNumber: take.number,
          });
        }
      } catch {
        setKept(!kept);
        onNotice("Couldn't update that take. Try again.");
      }
    },
    [funnel, onNotice]
  );

  // Reads the recording from memory: the page's CSP refuses to fetch a blob URL.
  const retrySave = useCallback(
    (takeId: string) => {
      const take = takesRef.current.find(item => item.id === takeId);
      const recording = recordingsRef.current.get(takeId);
      if (!take || !recording) return;
      setStatus(takeId, 'uploading');
      void saveTake(take, recording);
    },
    [saveTake, setStatus]
  );

  return { takes, takesRef, addTake, toggleKept, retrySave };
}

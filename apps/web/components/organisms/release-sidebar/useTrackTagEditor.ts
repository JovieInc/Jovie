'use client';

import { useState } from 'react';
import { toast } from '@/components/feedback';
import {
  parseTrackTagEdit,
  type TrackTag,
  type TrackTagField,
  type TrackTags,
} from '@/lib/discography/track-tags';

export const TRACK_TAG_SAVED_EVENT = 'jovie:track-tag-saved';
export interface TrackTagSaved {
  readonly recordingId: string;
  readonly field: TrackTagField;
  readonly tag: TrackTag;
}

export interface TrackTagEditor {
  readonly tags: TrackTags;
  readonly commit: (field: TrackTagField, draft: string) => void;
}

export function useTrackTagEditor(
  track: {
    profileId?: string;
    recordingId?: string;
    tags?: TrackTags;
  } | null
): TrackTagEditor | undefined {
  const [saved, setSaved] = useState<Record<string, TrackTags>>({});
  const { profileId, recordingId, tags } = track ?? {};
  if (!profileId || !recordingId) return undefined;

  return {
    tags: { ...tags, ...saved[recordingId] },
    commit(field, draft) {
      try {
        parseTrackTagEdit(field, draft);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : 'Invalid track tag'
        );
        return;
      }

      void import('@/app/app/(shell)/dashboard/releases/track-tag-actions')
        .then(({ saveTrackTag }) =>
          saveTrackTag({ profileId, recordingId, field, draft })
        )
        .then(
          tag => {
            globalThis.dispatchEvent(
              new CustomEvent<TrackTagSaved>(TRACK_TAG_SAVED_EVENT, {
                detail: { recordingId, field, tag },
              })
            );
            setSaved(previous => ({
              ...previous,
              [recordingId]: { ...previous[recordingId], [field]: tag },
            }));
          },
          () => toast.error('Could not save track tag. Try again.')
        );
    },
  };
}

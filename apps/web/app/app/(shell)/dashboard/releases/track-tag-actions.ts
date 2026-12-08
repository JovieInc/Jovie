'use server';

import { and, sql as drizzleSql, eq } from 'drizzle-orm';
import { invalidateReleaseCaches } from '@/lib/cache/releases';
import { db } from '@/lib/db';
import { discogRecordings } from '@/lib/db/schema/content';
import {
  parseTrackTagEdit,
  type TrackTag,
  type TrackTagField,
} from '@/lib/discography/track-tags';
import { requireOwnedReleaseProfile } from '@/lib/releases/owned-profile';

export async function saveTrackTag(params: {
  profileId: string;
  recordingId: string;
  field: TrackTagField;
  draft: string;
}): Promise<TrackTag> {
  const value = parseTrackTagEdit(params.field, params.draft);
  const owned = await requireOwnedReleaseProfile(params.profileId);
  const tag = { value, source: 'user' } as const;
  const [updated] = await db
    .update(discogRecordings)
    .set({
      metadata: drizzleSql`coalesce(${discogRecordings.metadata}, '{}'::jsonb) || jsonb_build_object(
        'userTrackTags', coalesce(${discogRecordings.metadata}->'userTrackTags', '{}'::jsonb)
          || ${JSON.stringify({ [params.field]: tag })}::jsonb
      )`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(discogRecordings.creatorProfileId, owned.profileId),
        eq(discogRecordings.id, params.recordingId)
      )
    )
    .returning({ id: discogRecordings.id });

  if (!updated) throw new Error('Track not found');

  invalidateReleaseCaches(owned.userId, owned.profileId);
  return tag;
}

import 'server-only';

import { and, sql as drizzleSql, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { discogReleases } from '@/lib/db/schema/content';
import type { GeneratedPitchDraft } from '@/lib/services/pitch/types';

/** WHERE clause that re-asserts profile ownership on release writes. */
export function ownedReleaseWhere(releaseId: string, creatorProfileId: string) {
  return and(
    eq(discogReleases.id, releaseId),
    eq(discogReleases.creatorProfileId, creatorProfileId)
  );
}

export async function updateOwnedReleaseMetadata(input: {
  releaseId: string;
  creatorProfileId: string;
  metadata: Record<string, unknown>;
}): Promise<boolean> {
  const result = await db
    .update(discogReleases)
    .set({
      metadata: input.metadata,
      updatedAt: new Date(),
    })
    .where(ownedReleaseWhere(input.releaseId, input.creatorProfileId));

  return (result.rowCount ?? 0) > 0;
}

export async function updateOwnedReleaseGeneratedPitches(input: {
  releaseId: string;
  creatorProfileId: string;
  generatedPitches: GeneratedPitchDraft;
}): Promise<boolean> {
  const result = await db
    .update(discogReleases)
    .set({ generatedPitches: input.generatedPitches })
    .where(ownedReleaseWhere(input.releaseId, input.creatorProfileId));

  return (result.rowCount ?? 0) > 0;
}

export async function mergeOwnedArtworkMetadata(input: {
  releaseId: string;
  creatorProfileId: string;
  artworkUrl: string;
  patch: Record<string, unknown>;
  expected?: { key: string; value: unknown };
}): Promise<boolean> {
  const [updated] = await db
    .update(discogReleases)
    .set({
      metadata: drizzleSql`coalesce(${discogReleases.metadata}, '{}'::jsonb) || ${JSON.stringify(input.patch)}::jsonb`,
      updatedAt: new Date(),
    })
    .where(
      and(
        ownedReleaseWhere(input.releaseId, input.creatorProfileId),
        eq(discogReleases.artworkUrl, input.artworkUrl),
        input.expected
          ? drizzleSql`${discogReleases.metadata} -> ${input.expected.key}::text = ${JSON.stringify(input.expected.value)}::jsonb`
          : undefined
      )
    )
    .returning({ id: discogReleases.id });
  return updated !== undefined;
}

export async function markOwnedReleaseChecked(
  releaseId: string,
  creatorProfileId: string
) {
  // Store verified absence too. Preserve concurrent edits to other metadata.
  const updated = await db.execute(drizzleSql`
 UPDATE discog_releases r SET metadata=coalesce(r.metadata,'{}'::jsonb) ||
 jsonb_build_object('discoveryCheckedAt',${new Date().toISOString()}::text)
 FROM creator_profiles cp
 WHERE r.id=${releaseId} AND cp.id=r.creator_profile_id AND cp.id=${creatorProfileId}
 RETURNING cp.user_id`);
  return updated.rows[0]?.user_id;
}

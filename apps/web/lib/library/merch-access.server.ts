import 'server-only';
import { and, eq, inArray } from 'drizzle-orm';

import { merchCards } from '@/lib/db/schema/merch';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { publicMerchCardPredicate } from '@/lib/merch/public-card.server';
import { merchItemPath } from './item-link';

export async function openMerchIds(handle: string, assets: readonly string[]) {
  const ids = assets
    .filter(asset => merchItemPath(handle, asset))
    .map(asset => asset.replace(/^merch-/, ''));
  if (!ids.length) return new Set<string>();
  const { getMerchMvpEnabled } = await import('@/lib/flags/profile-variant');
  if (!(await getMerchMvpEnabled(null))) return new Set<string>();
  const { db } = await import('@/lib/db');
  const rows = await db
    .select({ id: merchCards.id })
    .from(creatorProfiles)
    .innerJoin(merchCards, eq(merchCards.creatorProfileId, creatorProfiles.id))
    .where(and(publicMerchCardPredicate(handle), inArray(merchCards.id, ids)));
  return new Set(rows.map(row => 'merch-' + row.id));
}
export async function merchIsOpen(handle: string, assetId: string) {
  return (await openMerchIds(handle, [assetId])).has(assetId);
}

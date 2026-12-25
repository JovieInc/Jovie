import 'server-only';
import { and, sql as drizzleSql, eq } from 'drizzle-orm';
import { libraryAssetApprovalStatuses } from '@/lib/db/schema/library';
import { merchCards } from '@/lib/db/schema/merch';
import { creatorProfiles } from '@/lib/db/schema/profiles';

export function publicMerchProfileVisibilityPredicate() {
  return drizzleSql`NOT EXISTS (
    SELECT 1
    FROM ${libraryAssetApprovalStatuses}
    WHERE ${libraryAssetApprovalStatuses.creatorProfileId} = ${merchCards.creatorProfileId}
      AND ${libraryAssetApprovalStatuses.assetId} = 'merch-' || ${merchCards.id}::text
      AND ${libraryAssetApprovalStatuses.profileVisibility} = 'hidden'
  )`;
}

export function publicMerchCardPredicate(username: string) {
  return and(
    eq(creatorProfiles.usernameNormalized, username.toLowerCase()),
    eq(creatorProfiles.isPublic, true),
    eq(merchCards.status, 'live'),
    publicMerchProfileVisibilityPredicate()
  );
}

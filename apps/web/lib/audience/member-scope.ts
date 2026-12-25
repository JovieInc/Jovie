import { and, sql as drizzleSql, eq, type SQL } from 'drizzle-orm';
import { audienceMembers } from '@/lib/db/schema/analytics';

/**
 * A member id is not a capability. Public click and visit writers accept a
 * client-supplied id, so every read or write of that row must also bind the
 * creator profile the request claimed.
 */
export function audienceMemberInProfile(
  memberId: string,
  profileId: string
): SQL | undefined {
  return and(
    eq(audienceMembers.id, memberId),
    eq(audienceMembers.creatorProfileId, profileId)
  );
}

// A legacy named row can still own a network fingerprint. Also apply this
// predicate on the conflict retry and when a browser supplies a member id.
export function anonymousMember() {
  return and(
    eq(audienceMembers.type, 'anonymous'),
    drizzleSql`${audienceMembers.email} IS NULL AND ${audienceMembers.phone} IS NULL`
  );
}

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

// A legacy contact can occupy the unique slot. Reserve a separate slot for
// subsequent anonymous traffic without changing that contact or its history.
export function visitorKey(profileId: string, fingerprint: string) {
  return drizzleSql<string>`(CASE WHEN EXISTS (
    SELECT 1 FROM audience_members AS legacy
    WHERE legacy.creator_profile_id = ${profileId} AND legacy.fingerprint = ${fingerprint}
      AND (legacy.type <> 'anonymous' OR legacy.email IS NOT NULL OR legacy.phone IS NOT NULL)
  ) THEN ${`visitor:${fingerprint}`} ELSE ${fingerprint} END)`;
}

export function anonymousVisitor(profileId: string, fingerprint: string) {
  return and(
    eq(audienceMembers.creatorProfileId, profileId),
    anonymousMember(),
    eq(audienceMembers.fingerprint, visitorKey(profileId, fingerprint))
  );
}

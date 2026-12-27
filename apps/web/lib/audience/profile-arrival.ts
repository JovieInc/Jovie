import { createHash } from 'node:crypto';
import { and, sql as drizzleSql, eq } from 'drizzle-orm';
import type { DbOrTransaction } from '@/lib/db';
import { audienceActions, audienceMembers } from '@/lib/db/schema/analytics';

// The existing profile_visited action is the durable receipt. Serialize retries
// before reading it, in the transaction that also writes the member and view.
// Scope the untrusted browser UUID to this profile and event namespace.
export async function beginProfileArrival(
  tx: DbOrTransaction,
  profileId: string,
  arrivalId: string
): Promise<string | null> {
  const bytes = createHash('sha256')
    .update(
      `profile_visited:${profileId.toLowerCase()}:${arrivalId.toLowerCase()}`
    )
    .digest()
    .subarray(0, 16);
  // UUIDv8 keeps the JSON action id identical to Postgres' UUID rendering.
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  await tx.execute(
    drizzleSql`SELECT pg_advisory_xact_lock(hashtextextended(${id}, 0))`
  );
  const [receipt] = await tx
    .select({ id: audienceActions.id })
    .from(audienceActions)
    .where(
      and(
        eq(audienceActions.creatorProfileId, profileId),
        eq(audienceActions.id, id)
      )
    )
    .limit(1);
  return receipt ? null : id;
}

// /s/[code] only observes a redirect. Its profile landing and direct arrivals
// both come through /api/audience/visit. Increment in SQL so distinct parallel
// arrivals cannot overwrite one another with the same stale count.
export function profileVisitWrite(
  isBot: boolean,
  operation: 'insert' | 'update'
) {
  if (isBot) return {};
  return {
    visits:
      operation === 'insert'
        ? 1
        : drizzleSql<number>`${audienceMembers.visits} + 1`,
  };
}

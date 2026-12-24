import 'server-only';

import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import {
  isRecordBlockingPublication,
  readClaimVerification,
} from './claim-verification';

/**
 * What a buyer must know about their artist claim before paying.
 *
 * - `turned_down`: we could not confirm them, so they cannot buy again until
 *   a person looks at it.
 * - `proof_pending`: their page stays private until we confirm them, so
 *   checkout must show `PROOF_PENDING_TERMS` first.
 *
 * A subscription belongs to the account, so every profile on it counts. A
 * profile we did confirm keeps the account able to pay.
 */
export type CheckoutClaimState = 'clear' | 'proof_pending' | 'turned_down';

export async function readCheckoutClaimState(
  appUserId: string
): Promise<CheckoutClaimState> {
  const rows = await db
    .select({ settings: creatorProfiles.settings })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.userId, appUserId));
  const records = rows.flatMap(
    row => readClaimVerification(row.settings) ?? []
  );
  const turnedDown = records.filter(
    ({ status }) => status === 'rejected' || status === 'taken_down'
  );
  if (
    turnedDown.length > 0 &&
    !records.some(({ status }) => status === 'verified')
  ) {
    return 'turned_down';
  }
  return records.some(
    record =>
      !turnedDown.includes(record) && isRecordBlockingPublication(record)
  )
    ? 'proof_pending'
    : 'clear';
}

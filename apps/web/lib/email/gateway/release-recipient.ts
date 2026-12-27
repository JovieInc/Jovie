import { and, sql as drizzleSql, eq, isNull, lte } from 'drizzle-orm';
import { BASE_URL } from '@/constants/domains';
import {
  isReleaseEmailCanaryRecipient,
  readReleaseEmailCanaryScope,
} from '@/lib/canaries/release-email';
import { db } from '@/lib/db';
import { notificationSubscriptions as subs } from '@/lib/db/schema/analytics';
import { env } from '@/lib/env-server';
import { denyAudienceEffect } from '@/lib/outbound/audience-effect-policy';
import { verifyOneClickUnsubscribeToken } from '../one-click-unsubscribe-token';
import type { StreamEmailRequest } from './policy';

// Read the exact signed subscription on every attempt, even after a batch claim.
export async function verifyReleaseRecipient(request: StreamEmailRequest) {
  const { fanArtistId, headers } = request;
  const email = request.to.trim().toLowerCase();
  if (
    !fanArtistId ||
    headers?.['List-Unsubscribe-Post'] !== 'List-Unsubscribe=One-Click'
  )
    return false;
  const prefix = `<${BASE_URL}/api/notifications/unsubscribe/one-click?token=`;
  const header = headers['List-Unsubscribe'];
  if (!header?.startsWith(prefix) || !header.endsWith('>')) return false;
  const identity = verifyOneClickUnsubscribeToken(
    header.slice(prefix.length, -1)
  );
  if (!identity || identity.email.toLowerCase() !== email) return false;
  if (!denyAudienceEffect('audience.bulk.send').dispatchAllowed) {
    const scope = readReleaseEmailCanaryScope(env);
    if (
      !scope ||
      !isReleaseEmailCanaryRecipient(scope, {
        creatorProfileId: fanArtistId,
        channel: 'email',
        email,
      })
    )
      return false;
  }
  const [active] = await db
    .select({ id: subs.id })
    .from(subs)
    .where(
      and(
        signedSubscription(identity.subscriberId, email),
        eq(subs.creatorProfileId, fanArtistId),
        lte(subs.confirmedAt, new Date()),
        isNull(subs.unsubscribedAt),
        drizzleSql`(${subs.artistEmailOptOutAt} is null or ${subs.artistEmailOptInAt} > ${subs.artistEmailOptOutAt})`,
        drizzleSql`${subs.preferences} @> '{"newMusic":true,"releaseDay":true}'::jsonb`
      )
    );
  return Boolean(active);
}

export function signedSubscription(id: string, email: string) {
  return and(
    eq(subs.id, id),
    eq(subs.channel, 'email'),
    drizzleSql`lower(${subs.email}) = ${email.toLowerCase()}`
  );
}

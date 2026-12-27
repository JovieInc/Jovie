import { BASE_URL } from '@/constants/domains';
import {
  isReleaseEmailCanaryRecipient,
  readReleaseEmailCanaryScope,
} from '@/lib/canaries/release-email';
import { env } from '@/lib/env-server';
import { hasMusicConsent } from '@/lib/notifications/audience-alert-state';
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
  return hasMusicConsent(fanArtistId, identity.subscriberId, email);
}

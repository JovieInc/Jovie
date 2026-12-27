import { isAutomationUserAgent } from '@/lib/acquisition/synthetic-traffic';
import { activeProofCode, artistProofStage } from '@/lib/claim/artist-proof';
import type { ClaimVerificationRecord } from '@/lib/claim/claim-verification';
import {
  getEmailSendBlockReason,
  isInternalOrTestAccountEmail,
} from '@/lib/utils/email';

export function recipientAllowed(row: {
  profileId: string | null;
  picked: string | null;
  email: string | null;
  ua: string | null;
  optOut: boolean | null;
  suppressed: Date | null;
}) {
  return !!(
    row.email &&
    (row.profileId || row.picked) &&
    !row.optOut &&
    !row.suppressed &&
    !isInternalOrTestAccountEmail(row.email) &&
    !getEmailSendBlockReason(row.email) &&
    !isAutomationUserAgent(row.ua ?? '')
  );
}

export function selectedArtist(
  linked: string | null,
  settings: Record<string, unknown> | null
) {
  const selection = settings?.onboarding;
  const picked =
    selection &&
    typeof selection === 'object' &&
    'selectedSpotifyArtistId' in selection
      ? selection.selectedSpotifyArtistId
      : null;
  return linked ?? (typeof picked === 'string' ? picked : null);
}

export function liveCode(
  check: ClaimVerificationRecord | null,
  artistId: string | null,
  now: Date
) {
  if (
    !check ||
    check.spotifyArtistId !== artistId ||
    artistProofStage(check) !== 'proof_needed'
  )
    return null;
  return activeProofCode(check, now)?.code ?? null;
}

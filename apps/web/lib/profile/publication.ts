import 'server-only';

import {
  isPublicationPending,
  readClaimVerification,
  requiresClaimVerification,
} from '@/lib/claim/claim-verification';
import type { DbOrTransaction } from '@/lib/db';

interface Profile {
  readonly isPublic?: boolean | null;
  readonly ownerPublicationChoice?: boolean | null;
  readonly settings?: unknown;
  readonly spotifyId?: string | null;
  readonly spotifyFollowers?: number | null;
  readonly userId?: string | null;
}

/** Both a linked artist and a selection held back from the catalog count. */
function selectedArtist(settings: unknown): string | null {
  const value = (
    settings as { onboarding?: { selectedSpotifyArtistId?: unknown } } | null
  )?.onboarding?.selectedSpotifyArtistId;
  return typeof value === 'string' && value.trim() ? value : null;
}

/**
 * The only positive creator visibility write. An omitted field preserves the
 * current visibility on update. Inserts always supply a value (DB default true).
 * Pass the settings being committed on verification and the locked row on retry.
 */
export async function profilePublication(input: {
  readonly current: Profile | null;
  readonly settings?: unknown;
  readonly userId?: string;
  readonly tx?: DbOrTransaction;
  readonly proofRequired?: boolean;
  readonly ownerRequest?: boolean;
  readonly eligible?: boolean;
}): Promise<{ isPublic?: boolean }> {
  const { current } = input;
  if (current?.isPublic) return {};
  if (!input.ownerRequest && current?.ownerPublicationChoice != null) return {};
  if (input.eligible === false) return { isPublic: false };

  const settings = input.settings ?? current?.settings;
  if (isPublicationPending(settings)) {
    return { isPublic: false };
  }

  const proof = readClaimVerification(settings);
  const artist =
    current?.spotifyId ??
    selectedArtist(settings) ??
    selectedArtist(current?.settings) ??
    proof?.spotifyArtistId;
  const verified =
    proof?.status === 'verified' && proof.spotifyArtistId === artist;
  const userId = input.userId ?? current?.userId;
  if (artist && !verified && userId) {
    if (requiresClaimVerification(current?.spotifyFollowers))
      return { isPublic: false };
    if (input.proofRequired !== undefined)
      return { isPublic: !input.proofRequired };
    const { requiresProofBeforePublic } = await import(
      '@/lib/waitlist/golden-path-admission.server'
    );
    if (await requiresProofBeforePublic(userId, input.tx))
      return { isPublic: false };
  }
  return { isPublic: true };
}

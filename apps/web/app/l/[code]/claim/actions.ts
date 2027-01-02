'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { buildVerifiedProfileClaimHref } from '@/data/marketingCtaIntents';
import { jovieLinkClaimPath } from '@/lib/library/item-link';
import {
  allowIfRateLimitBackendDegraded,
  claimTokenAccessLimiter,
} from '@/lib/rate-limit';
import { claimCreditedArtistProfile } from '@/lib/smart-link-mvp/artist-credits.server';
import { isTakenDown } from '@/lib/smart-link-mvp/identity';
import { findSmartLinkPageByCode } from '@/lib/smart-link-mvp/store';
import { extractClientIP } from '@/lib/utils/ip-extraction';

const claimSchema = z.object({
  code: z.string().regex(/^[a-z2-9]{8}$/),
  spotifyId: z.string().regex(/^[A-Za-z0-9]{22}$/),
});

/**
 * An artist pressed Claim on a Jovie link that credits them: put up their
 * unclaimed profile, then send them to its verified claim. Only an exact
 * credit stored on that link counts, so a made-up ID creates nothing.
 */
export async function claimCreditedArtist(form: FormData): Promise<void> {
  const parsed = claimSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) redirect('/');
  const { code, spotifyId } = parsed.data;
  const retryHref = `${jovieLinkClaimPath(code)}?claim=failed`;

  const limit = allowIfRateLimitBackendDegraded(
    await claimTokenAccessLimiter.limit(extractClientIP(await headers())),
    { route: '/l/[code]/claim', operation: 'smart_link_claim' }
  );
  if (!limit?.success) redirect(retryHref);

  const link = await findSmartLinkPageByCode(code);
  const credit =
    link && !isTakenDown(link)
      ? link.artistCredits?.find(artist => artist.spotifyId === spotifyId)
      : undefined;
  const handle = credit ? await claimCreditedArtistProfile(code, credit) : null;
  redirect(handle ? buildVerifiedProfileClaimHref(handle) : retryHref);
}

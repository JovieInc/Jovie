import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  type SmartLinkClaimRow,
  SmartLinkClaimView,
} from '@/components/features/smart-links/SmartLinkClaimView';
import {
  bylineForLink,
  shouldRefreshArtistCredits,
} from '@/lib/smart-link-mvp/artist-credits';
import {
  type CreditProfile,
  loadCreditProfiles,
  scheduleSmartLinkArtistCredits,
} from '@/lib/smart-link-mvp/artist-credits.server';
import { isTakenDown } from '@/lib/smart-link-mvp/identity';
import { findSmartLinkPageByCode } from '@/lib/smart-link-mvp/store';
import { claimCreditedArtist } from './actions';

export const dynamic = 'force-dynamic';

const CODE_PATTERN = /^[a-z2-9]{8}$/;

export const metadata: Metadata = {
  title: 'Claim your artist profile',
  robots: { index: false, follow: false },
};

/**
 * Each artist credited on an unclaimed Jovie link claims through their own
 * Jovie profile (`/{handle}/claim`), which verifies ownership before
 * anything is attached. Opening this page creates nothing and proves nothing:
 * an artist without a profile gets one only when they press Claim.
 */
export default async function ClaimJovieLinkPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ code: string }>;
  readonly searchParams?: Promise<
    Record<string, string | string[] | undefined>
  >;
}) {
  const { code } = await params;
  if (!CODE_PATTERN.test(code)) notFound();
  const link = await findSmartLinkPageByCode(code);
  if (!link || isTakenDown(link)) notFound();

  const credits = link.artistCredits ?? [];
  const profiles = await loadCreditProfiles(
    credits.map(credit => credit.spotifyId)
  ).catch(() => new Map<string, CreditProfile>());
  if (shouldRefreshArtistCredits(link, Date.now())) {
    scheduleSmartLinkArtistCredits(code);
  }

  const rows: SmartLinkClaimRow[] =
    credits.length > 0
      ? credits.map(credit => ({
          name: credit.name,
          spotifyId: credit.spotifyId,
          profile: profiles.get(credit.spotifyId) ?? null,
        }))
      : bylineForLink(null, new Map(), link.artistName).map(entry => ({
          name: entry.name,
          profile: null,
        }));

  return (
    <SmartLinkClaimView
      code={code}
      title={link.title}
      rows={rows}
      claimAction={claimCreditedArtist}
      failed={(await searchParams)?.claim === 'failed'}
    />
  );
}

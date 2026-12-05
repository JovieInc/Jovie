import { Button } from '@jovie/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { APP_ROUTES } from '@/constants/routes';
import {
  bylineForLink,
  shouldRefreshArtistCredits,
} from '@/lib/smart-link-mvp/artist-credits';
import {
  type CreditProfile,
  loadCreditProfiles,
  scheduleSmartLinkArtistCredits,
} from '@/lib/smart-link-mvp/artist-credits.server';
import { findSmartLinkPageByCode } from '@/lib/smart-link-mvp/store';

export const dynamic = 'force-dynamic';

const CODE_PATTERN = /^[a-z2-9]{8}$/;

export const metadata: Metadata = {
  title: 'Claim this Jovie link',
  robots: { index: false, follow: false },
};

interface ClaimRow {
  readonly name: string;
  readonly profile: CreditProfile | null;
}

/**
 * Each artist credited on an unclaimed Jovie link claims through their own
 * Jovie profile (`/{handle}/claim`), which verifies ownership before
 * anything is attached. Opening this page creates nothing and proves nothing.
 */
export default async function ClaimJovieLinkPage({
  params,
}: {
  readonly params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  if (!CODE_PATTERN.test(code)) notFound();
  const link = await findSmartLinkPageByCode(code);
  if (!link) notFound();

  const credits = link.artistCredits ?? [];
  const profiles = await loadCreditProfiles(
    credits.map(credit => credit.spotifyId)
  ).catch(() => new Map<string, CreditProfile>());
  if (shouldRefreshArtistCredits(link, profiles.size, Date.now())) {
    scheduleSmartLinkArtistCredits(code);
  }

  const rows: ClaimRow[] =
    credits.length > 0
      ? credits.map(credit => ({
          name: credit.name,
          profile: profiles.get(credit.spotifyId) ?? null,
        }))
      : bylineForLink(null, new Map(), link.artistName).map(entry => ({
          name: entry.name,
          profile: null,
        }));

  return (
    <main className='mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-8 px-6 py-16'>
      <header className='flex flex-col gap-3'>
        <p className='text-sm text-secondary-token'>Jovie</p>
        <h1 className='text-balance text-3xl font-semibold tracking-tight'>
          Claim Your Artist Profile
        </h1>
        <p className='text-base leading-7 text-secondary-token'>
          {link.title ? `${link.title} has a free Jovie link.` : null} Each
          artist on it has a Jovie profile. Claim yours to own this link and
          your page. We verify it&apos;s you before anything changes.
        </p>
      </header>

      {rows.length > 0 ? (
        <ul className='flex flex-col divide-y divide-subtle rounded-2xl bg-surface-1 ring-1 ring-inset ring-subtle'>
          {rows.map(row => (
            <li
              key={row.profile?.handle ?? row.name}
              className='flex items-center justify-between gap-4 px-5 py-4'
              data-testid='smart-link-claim-artist'
            >
              {row.profile ? (
                <Link
                  href={`/${row.profile.handle}`}
                  className='truncate text-base font-medium hover:text-primary-token'
                >
                  {row.name}
                </Link>
              ) : (
                <span className='truncate text-base font-medium'>
                  {row.name}
                </span>
              )}
              <ClaimAction profile={row.profile} />
            </li>
          ))}
        </ul>
      ) : null}

      <div className='flex flex-wrap gap-x-6 gap-y-2 text-sm text-secondary-token'>
        <Link href={`/l/${code}`} className='hover:text-primary-token'>
          Back to the link
        </Link>
        <Link href={APP_ROUTES.CLAIM} className='hover:text-primary-token'>
          Find your artist
        </Link>
        <Link
          href={APP_ROUTES.SMART_LINKS}
          className='hover:text-primary-token'
        >
          Make your own
        </Link>
      </div>
    </main>
  );
}

function ClaimAction({ profile }: Readonly<{ profile: CreditProfile | null }>) {
  if (!profile) {
    return (
      <span className='shrink-0 text-sm text-tertiary-token'>Setting up</span>
    );
  }
  if (profile.isClaimed) {
    return (
      <span className='shrink-0 text-sm text-tertiary-token'>Claimed</span>
    );
  }
  return (
    <Button asChild variant='secondary' size='sm'>
      <Link href={`/${profile.handle}/claim`}>Claim</Link>
    </Button>
  );
}

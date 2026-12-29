import Link from 'next/link';
import { APP_ROUTES } from '@/constants/routes';

export interface SmartLinkClaimRow {
  readonly name: string;
  readonly profile: {
    readonly handle: string;
    readonly isClaimed: boolean;
  } | null;
}

/**
 * The claim list for one free Jovie link: every credited artist, each with
 * its own verified claim path (`/{handle}/claim`). Pure presentation.
 */
export function SmartLinkClaimView({
  code,
  title,
  rows,
}: Readonly<{
  code: string;
  title: string | null;
  rows: readonly SmartLinkClaimRow[];
}>) {
  return (
    <main className='mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-8 px-6 py-16'>
      <header className='flex flex-col gap-3'>
        <p className='text-sm text-secondary-token'>Jovie</p>
        <h1 className='text-balance text-3xl font-semibold tracking-tight'>
          Claim Your Artist Profile
        </h1>
        <p className='text-base leading-7 text-secondary-token'>
          {title ? `${title} has a free Jovie link.` : null} Each artist on it
          has a Jovie profile. Claim yours to edit it and collect fans&apos;
          emails and phone numbers there. We verify it&apos;s you before
          anything changes.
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
        <Link href={APP_ROUTES.START} className='hover:text-primary-token'>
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

function ClaimAction({
  profile,
}: Readonly<{ profile: SmartLinkClaimRow['profile'] }>) {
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
  // A plain link keeps this page free of client JS.
  return (
    <Link
      href={`/${profile.handle}/claim`}
      className='shrink-0 text-sm font-medium text-primary-token underline-offset-4 hover:underline'
    >
      Claim
    </Link>
  );
}

'use client';

import { DspBadge } from '@/components/atoms/DspBadge';
import { cn } from '@/lib/utils';

interface SpotifyAccountIdentityProps {
  readonly displayName?: string | null;
  readonly handle?: string | null;
  readonly accountId?: string | null;
  readonly href?: string | null;
  readonly className?: string;
}

export function getSpotifyAccountLabel({
  displayName,
  handle,
  accountId,
}: Pick<
  SpotifyAccountIdentityProps,
  'displayName' | 'handle' | 'accountId'
>): string {
  const name = displayName?.trim();
  if (name) return name;
  const normalizedHandle = handle?.trim().replace(/^@/, '');
  if (normalizedHandle) return `@${normalizedHandle}`;
  return accountId?.trim() || 'Spotify account';
}

/** One account identity treatment for Spotify across rows, cards, and rails. */
export function SpotifyAccountIdentity({
  displayName,
  handle,
  accountId,
  href,
  className,
}: SpotifyAccountIdentityProps) {
  const label = getSpotifyAccountLabel({ displayName, handle, accountId });

  const identityProps = {
    className: cn(
      'inline-flex max-w-full min-w-0 items-center gap-1.5 text-xs',
      href &&
        'rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      className
    ),
    'data-testid': 'spotify-account-identity',
    title: label,
  };
  const content = (
    <>
      <DspBadge provider='spotify' className='shrink-0' />{' '}
      {label !== 'Spotify' && <span className='min-w-0 truncate'>{label}</span>}
    </>
  );

  return href ? (
    <a
      {...identityProps}
      href={href}
      target='_blank'
      rel='noopener noreferrer'
      aria-label={label === 'Spotify' ? label : `Spotify: ${label}`}
    >
      {content}
    </a>
  ) : (
    <div {...identityProps}>{content}</div>
  );
}

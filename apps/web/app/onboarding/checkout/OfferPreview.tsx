import Image from 'next/image';
import { VerifiedBadge } from '@/components/atoms/VerifiedBadge';
import { paywall, releaseWhen } from '@/lib/billing/offer/paywall';
import {
  findUpcomingRelease,
  previewArtistName,
  type UpgradePreview,
} from '@/lib/billing/upgrade-preview';
import styles from './offer.module.css';

const artwork = { unoptimized: true, width: 126, height: 126 };
export function OfferPreview({
  preview,
  now,
  withBadge,
}: Readonly<{ preview: UpgradePreview; now: number; withBadge: boolean }>) {
  const { artist, releases } = preview;
  const name = previewArtistName(artist);
  const upcoming = findUpcomingRelease(releases, now);
  const release =
    upcoming ??
    releases.find(
      item => !item.releaseDate || Date.parse(item.releaseDate) <= now
    );

  return (
    <figure
      className={styles.phone}
      data-testid='upgrade-profile-preview'
      aria-label={paywall.previewLabel(name, artist.username)}
    >
      <div className='flex items-center gap-4'>
        {artist.avatarUrl && (
          <Image
            {...artwork}
            alt=''
            src={artist.avatarUrl}
            className='aspect-square shrink-0 rounded-full object-cover'
          />
        )}
        <div className='min-w-0'>
          <div
            className='line-clamp-2 text-xl leading-tight md:text-2xl'
            title={name}
          >
            {name}
            {/* What the headline offers, not a status they have today. */}
            {withBadge && (
              <span aria-hidden className='pointer-events-none ms-2'>
                <VerifiedBadge size='sm' />
              </span>
            )}
          </div>
          <div
            className='mt-1 line-clamp-2 text-sm text-secondary-token'
            title={`jov.ie/${artist.username}`}
          >
            jov.ie/{artist.username}
          </div>
          <span
            aria-hidden
            className='mt-2.5 inline-block rounded-full bg-white/15 px-3.5 py-1.5 text-xs font-semibold'
          >
            {paywall.alerts}
          </span>
        </div>
      </div>
      {release && (
        <div className='mt-5 flex items-center gap-4'>
          {release.artworkUrl && (
            <Image
              {...artwork}
              alt=''
              src={release.artworkUrl}
              className='aspect-square shrink-0 rounded-xl object-cover'
            />
          )}
          <div className='min-w-0'>
            <div
              className='line-clamp-2 text-base font-medium md:text-lg'
              title={release.title}
            >
              {release.title}
            </div>
            {upcoming?.releaseDate && (
              <div className='mt-1 text-sm text-secondary-token'>
                {paywall.releaseDate(releaseWhen(upcoming.releaseDate, now))}
              </div>
            )}
          </div>
        </div>
      )}
    </figure>
  );
}

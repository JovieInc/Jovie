'use client';

import { Button } from '@jovie/ui';
import { Globe, Lock } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useOptionalDashboardData } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { ReleaseArtworkThumb } from '@/components/atoms/ReleaseArtworkThumb';
import { SocialIcon } from '@/components/atoms/SocialIcon';
import { EntityHeaderThumbnail } from '@/components/molecules/drawer/EntityHeader';
import { QRCode } from '@/components/molecules/QRCode';
import { getProfileUrl, HOSTNAME } from '@/constants/domains';
import type { ArtistProofStage } from '@/lib/claim/artist-proof';
import { CLAIM_STATUS_HREF } from '@/lib/claim/claim-status-href';
import { useDashboardSocialLinksQuery } from '@/lib/queries/useDashboardSocialLinksQuery';
import {
  type RecentRelease,
  useRecentReleasesQuery,
} from '@/lib/queries/useRecentReleasesQuery';

const MAX_RELEASES = 4;
const MAX_LINKS = 5;

type OpenStage = Exclude<ArtistProofStage, 'approved'>;

/** One line and one button per claim stage, while the page is private. */
const PRIVATE_STAGE: Record<OpenStage, { line: string; action: string }> = {
  proof_needed: {
    line: 'Confirm it’s you, and anyone can open it.',
    action: 'Confirm It’s You',
  },
  more_proof_needed: {
    line: 'We need one more thing to confirm it’s you.',
    action: 'Confirm It’s You',
  },
  being_checked: {
    line: 'We’re checking it’s you. Then anyone can open it.',
    action: 'See Where It Stands',
  },
  not_confirmed: {
    line: 'We couldn’t confirm it’s you.',
    action: 'See What You Can Do',
  },
};

const RELEASE_TYPES: Record<string, string> = {
  single: 'Single',
  ep: 'EP',
  album: 'Album',
  compilation: 'Compilation',
  live: 'Live',
  mixtape: 'Mixtape',
};

function releaseLine(release: RecentRelease, now: Date): string {
  const date = release.releaseDate ? new Date(release.releaseDate) : null;
  if (date && date > now) {
    const day = date.toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      timeZone: 'UTC',
    });
    return `Out ${day}`;
  }
  return RELEASE_TYPES[release.releaseType] ?? 'Release';
}

export interface WelcomePageViewProps {
  readonly name: string;
  readonly username: string;
  readonly avatarUrl: string | null;
  readonly isPublic: boolean;
  readonly stage: ArtistProofStage | null;
  /** Null reserves space while loading. Undefined means the request failed. */
  readonly releases: readonly RecentRelease[] | null | undefined;
  readonly platforms: readonly string[];
  readonly now?: Date;
}

export function WelcomePageView({
  name,
  username,
  avatarUrl,
  isPublic,
  stage,
  releases,
  platforms,
  now = new Date(),
}: WelcomePageViewProps) {
  const url = getProfileUrl(username);
  const address = `${HOSTNAME}/${username}`;
  const pending =
    !isPublic && stage && stage !== 'approved' ? PRIVATE_STAGE[stage] : null;
  const line = isPublic ? 'Anyone can open it.' : pending?.line;

  return (
    <section
      aria-label='Your Page'
      className='system-b-welcome-page'
      data-testid='chat-welcome-page'
    >
      <h2 className='text-balance text-2xl font-medium tracking-tight text-primary-token'>
        {isPublic ? 'Your page is live' : 'Your page is ready'}, {name}.
      </h2>
      {line ? (
        <p className='mt-1 text-base text-secondary-token'>{line}</p>
      ) : null}

      <div className='system-b-welcome-page-preview'>
        {avatarUrl ? (
          <div className='system-b-welcome-page-wash' aria-hidden='true'>
            <EntityHeaderThumbnail
              variant='person'
              src={avatarUrl}
              alt=''
              size={96}
              sizes='96px'
              className='min-h-full min-w-full'
            />
          </div>
        ) : null}

        <div className='flex items-center gap-5 sm:gap-8'>
          <EntityHeaderThumbnail
            variant='person'
            name={name}
            alt=''
            src={avatarUrl}
            size={128}
            sizes='128px'
            priority
            // Its own size is inline, so only a cap can make it smaller.
            className='max-h-20 max-w-20 sm:max-h-32 sm:max-w-32'
          />
          <div className='min-w-0 flex-1'>
            <p className='truncate text-xl font-medium tracking-tight sm:text-3xl'>
              {name}
            </p>
            <p className='mt-1 truncate text-sm'>{address}</p>
            {platforms.length > 0 ? (
              <div className='mt-3 flex items-center gap-4' aria-hidden='true'>
                {platforms.slice(0, MAX_LINKS).map(platform => (
                  <SocialIcon
                    key={platform}
                    platform={platform}
                    className='size-4'
                  />
                ))}
              </div>
            ) : null}
          </div>
          {isPublic ? (
            <figure
              className='hidden shrink-0 flex-col items-end md:flex'
              data-testid='chat-welcome-page-qr'
            >
              <QRCode
                data={url}
                size={104}
                label={`QR code for ${address}`}
                className='rounded-lg'
              />
              <figcaption className='mt-2 text-xs'>
                Scan to see it on your phone
              </figcaption>
            </figure>
          ) : null}
        </div>

        {releases === undefined ? (
          <p role='status' className='mt-7 text-sm'>
            Recent releases are unavailable right now.
          </p>
        ) : releases === null || releases.length > 0 ? (
          <ul className='mt-7 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4'>
            {(releases ?? Array.from({ length: MAX_RELEASES }, () => null))
              .slice(0, MAX_RELEASES)
              .map((release, index) => (
                <li
                  key={release?.id ?? `loading-${index}`}
                  className={index > 1 ? 'hidden min-w-0 sm:block' : 'min-w-0'}
                >
                  {release ? (
                    <>
                      <ReleaseArtworkThumb
                        src={release.artworkUrl}
                        alt=''
                        size={160}
                        fluid
                      />
                      <p className='mt-2 truncate text-sm font-medium'>
                        {release.title}
                      </p>
                      <p className='truncate text-xs'>
                        {releaseLine(release, now)}
                      </p>
                    </>
                  ) : (
                    <div
                      aria-hidden='true'
                      className='system-b-welcome-page-slot'
                    />
                  )}
                </li>
              ))}
          </ul>
        ) : null}
      </div>

      <div className='mt-5 flex min-h-8 items-center justify-between gap-4'>
        {isPublic ? (
          <Button asChild size='sm'>
            <a href={url} target='_blank' rel='noopener noreferrer'>
              See Your Page
            </a>
          </Button>
        ) : pending ? (
          <Button asChild size='sm'>
            <Link href={CLAIM_STATUS_HREF} prefetch={false}>
              {pending.action}
            </Link>
          </Button>
        ) : (
          <span />
        )}
        <p className='flex items-center gap-1.5 text-sm text-secondary-token'>
          {isPublic ? (
            <Globe className='size-3.5' aria-hidden='true' />
          ) : (
            <Lock className='size-3.5' aria-hidden='true' />
          )}
          {isPublic ? 'Public' : 'Private for now'}
        </p>
      </div>
    </section>
  );
}

/**
 * The first chat after setup: their finished page, drawn from what is true
 * now, and the one next step. `fallback` is the saved message, for places that
 * hold no signed-in profile.
 */
export function ChatWelcomePage({
  fallback,
}: {
  readonly fallback: ReactNode;
}) {
  const data = useOptionalDashboardData();
  const profile = data?.selectedProfile;
  const { data: releases, isPending } = useRecentReleasesQuery(profile?.id);
  const { data: links } = useDashboardSocialLinksQuery(profile?.id ?? '');
  if (!profile?.username) return fallback;

  return (
    <WelcomePageView
      name={profile.displayName?.trim() || profile.username}
      username={profile.username}
      avatarUrl={profile.avatarUrl}
      isPublic={profile.isPublic === true}
      stage={data?.claimStage ?? null}
      releases={isPending ? null : releases}
      platforms={[...new Set((links ?? []).map(link => link.platform))]}
    />
  );
}

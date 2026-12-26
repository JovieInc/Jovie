'use client';

import { Button } from '@jovie/ui';
import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import { VerifiedBadge } from '@/components/atoms/VerifiedBadge';
import styles from '@/components/features/presence/presence-workspace.module.css';
import { toast } from '@/components/feedback';
import { getProfileUrl, HOSTNAME } from '@/constants/domains';
import { copyToClipboard } from '@/hooks/useClipboard';
import { getPresenceHandle } from '@/lib/profile-surfaces/presence-identity';
import type { Artist } from '@/types/db';
import type { ProfilesWorkspaceData, ProfileWorkspaceRow } from './data';

export const PROFILE_LABELS = {
  edit: 'Edit Jovie profile',
  fix: 'Fix with Jovie',
  add: 'Add profile',
  connected: 'Connected profiles',
} as const;

const checkedDate = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});
export function formatChecked(value: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return null;
  return checkedDate.format(new Date(value));
}

export function observedHandle(row: ProfileWorkspaceRow) {
  return row.rowType === 'surface' && row.handle?.trim()
    ? getPresenceHandle(row)
    : null;
}

export function profileFacts(
  { artist, lastObservedAt }: ProfilesWorkspaceData,
  rows: readonly ProfileWorkspaceRow[]
) {
  const services = new Set<string>();
  const matchingNames = new Set<string>();
  const verifiedPhotos = new Set<string>();

  const name = artist.name.trim().toLowerCase();
  for (const row of rows) {
    if (
      row.rowType !== 'surface' ||
      row.kind === 'jovie' ||
      row.id.startsWith('preview:') ||
      !row.platform
    )
      continue;
    services.add(row.platform);
    if (name && row.observedDisplayName?.trim().toLowerCase() === name)
      matchingNames.add(row.platform);
    const photo = row.identityPhoto;
    if (photo?.kind === 'profile' && photo.verified && photo.url)
      verifiedPhotos.add(row.platform);
  }
  const total = services.size;
  return [
    total ? `On ${total} ${total === 1 ? 'service' : 'services'}` : null,
    matchingNames.size
      ? `same name on ${matchingNames.size > 1 && matchingNames.size === total ? 'all ' : ''}${matchingNames.size}`
      : null,
    verifiedPhotos.size ? `your photo on ${verifiedPhotos.size}` : null,
    formatChecked(lastObservedAt)
      ? `checked ${formatChecked(lastObservedAt)?.split(',')[0]}`
      : null,
  ].filter((value): value is string => Boolean(value));
}

async function sharePage(url: string) {
  try {
    if (navigator.share) return await navigator.share({ url });
    if (await copyToClipboard(url)) {
      toast.success('Link copied');
      return;
    }
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return;
  }
  toast.error('Could not share page');
}

export function ProfileEditorial({
  data,
  rows,
  onEdit,
  artist,
}: Readonly<{
  data: ProfilesWorkspaceData;
  rows: readonly ProfileWorkspaceRow[];
  artist?: Artist;
  onEdit?: () => void;
}>) {
  const { username } = data.artist;
  const name = artist?.name?.trim() || data.artist.name.trim();
  const handle = artist?.handle?.trim().replace(/^@/, '') || username;
  const avatarUrl = artist?.image_url?.trim() || data.artist.avatarUrl;
  const identity = [
    handle && '@' + handle,
    username && HOSTNAME + '/' + username,
  ]
    .filter(Boolean)
    .join(' · ');
  const bio = artist?.tagline?.trim();
  const details = Object.entries({
    'Lives in': artist?.location?.trim(),
    From: artist?.hometown?.trim(),
    Sound: artist?.genres
      ?.map(genre => genre.trim())
      .filter(Boolean)
      .join(', '),
  }).filter(([, value]) => value);
  const [failed, setFailed] = useState<string>();
  const facts = profileFacts(data, rows);
  const url = username && getProfileUrl(username);
  return (
    <header className={styles.editorial}>
      <div className='flex min-w-0 flex-col gap-4 sm:flex-row sm:items-center sm:gap-6'>
        {avatarUrl && failed !== avatarUrl ? (
          <div className={styles.artistPhoto}>
            <Image
              src={avatarUrl}
              loading='eager'
              unoptimized
              width={120}
              height={120}
              alt=''
              className='size-full rounded-full object-cover'
              onError={() => setFailed(avatarUrl)}
            />
            {artist?.is_verified ? (
              <VerifiedBadge size='lg' className='absolute bottom-1 right-1' />
            ) : null}
          </div>
        ) : null}
        <div className='min-w-0'>
          {name ? (
            <h1
              aria-label={name}
              className='line-clamp-2 text-balance break-words font-bold leading-tight tracking-tight'
            >
              {onEdit ? (
                <button
                  type='button'
                  className='text-left'
                  aria-label={PROFILE_LABELS.edit}
                  onClick={onEdit}
                >
                  {name}
                </button>
              ) : (
                name
              )}
            </h1>
          ) : null}
          {identity ? (
            <p className='mt-1 break-words text-app text-secondary-token'>
              {identity}
            </p>
          ) : null}
          {bio ? (
            <p className={styles.bio} title={bio}>
              {bio}
            </p>
          ) : null}
          {details.length ? (
            <dl className='mt-3 flex flex-wrap gap-x-6 gap-y-1 text-app'>
              {details.map(([label, value]) => (
                <div key={label}>
                  <dt className='text-xs text-secondary-token'>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </div>
      </div>
      <div className='flex shrink-0 flex-wrap gap-2'>
        {url ? (
          <>
            <Button size='sm' onClick={() => void sharePage(url)}>
              Share
            </Button>
            <Button asChild variant='secondary' size='sm'>
              <a href={url} target='_blank' rel='noopener noreferrer'>
                Open page
              </a>
            </Button>
          </>
        ) : null}
        <Button asChild variant='secondary' size='sm'>
          <Link href='/app/profile'>Edit</Link>
        </Button>
      </div>
      {facts.length ? (
        <p
          className='col-span-full text-right text-xs text-secondary-token'
          title={facts.join(' · ')}
        >
          {facts.map((part, index) => (
            <span
              key={part}
              className={
                facts.length > 3 && index === 1 ? 'hidden sm:inline' : undefined
              }
            >
              {index ? ' · ' : ''}
              {part}
            </span>
          ))}
        </p>
      ) : null}
    </header>
  );
}

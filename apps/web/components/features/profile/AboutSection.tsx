'use client';

import { PlainButton } from '@jovie/ui';
import { Calendar, Download, Home, Loader2, MapPin } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useState } from 'react';
import { ImageWithFallback } from '@/components/atoms/ImageWithFallback';
import { toast } from '@/components/feedback';
import { formatPublicContactSubtitle } from '@/lib/contacts/format-public-contact';
import type { EntityMentionSegment } from '@/lib/profile/entity-mentions';
import type { PublicContact } from '@/types/contacts';
import type { Artist } from '@/types/db';
import type { PressPhoto } from '@/types/press-photos';
import { EntityMentionText } from './EntityMentionText';

const INITIAL_PRESS_PHOTOS_VISIBLE = 6;

interface AboutSectionProps {
  readonly artist: Artist;
  readonly genres?: string[] | null;
  readonly pressPhotos?: readonly PressPhoto[];
  readonly allowPhotoDownloads?: boolean;
  /**
   * Optional entity-linked segments for `artist.tagline` (computed
   * server-side). Falls back to plain text when omitted.
   */
  readonly bioSegments?: readonly EntityMentionSegment[];
  /**
   * Selected-credits paragraph as entity-linked segments (computed
   * server-side from structured release-credit edges). Omitted when the
   * profile has no verified credits.
   */
  readonly creditSegments?: readonly EntityMentionSegment[];
  /**
   * Public booking/contact entries. Rendered as a link list into the
   * Contact view; omitted entirely when the profile has none.
   */
  readonly contacts?: readonly PublicContact[];
}

function sanitizeFilename(value: string): string {
  const sanitized = value
    .replaceAll(/[^a-zA-Z0-9\s-]/g, '')
    .replaceAll(/\s+/g, '-')
    .toLowerCase()
    .slice(0, 100);
  return sanitized || 'press-photo';
}

async function downloadPressPhoto(
  photo: PressPhoto,
  artist: Artist,
  index: number
): Promise<'downloaded' | 'opened_tab' | 'blocked'> {
  if (!photo.blobUrl) {
    return 'blocked';
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30_000);
    const response = await fetch(photo.blobUrl, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${sanitizeFilename(artist.handle ?? artist.name)}-press-${index + 1}.avif`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    return 'downloaded';
  } catch {
    const popup = globalThis.open(
      photo.blobUrl,
      '_blank',
      'noopener,noreferrer'
    );
    return popup === null ? 'blocked' : 'opened_tab';
  }
}

interface AboutContactRow {
  readonly id: string;
  readonly roleLabel: string;
  readonly subtitle: string;
}

/**
 * The About summary is a link list into the Contact view, which lists every
 * contact. One row per role keeps two entries for the same role from
 * rendering as a duplicate "Brand partnerships" (walk 2026-11-09); the row
 * keeps the first contact's subtitle that has one.
 */
function groupAboutContactsByRole(
  contacts: readonly PublicContact[]
): AboutContactRow[] {
  const rows = new Map<string, AboutContactRow>();
  for (const contact of contacts) {
    const key = contact.roleLabel.trim().toLowerCase();
    const subtitle = formatPublicContactSubtitle(contact);
    const existing = rows.get(key);
    if (!existing) {
      rows.set(key, { id: contact.id, roleLabel: contact.roleLabel, subtitle });
    } else if (!existing.subtitle && subtitle) {
      rows.set(key, { ...existing, subtitle });
    }
  }
  return [...rows.values()];
}

export function AboutSection({
  artist,
  genres,
  pressPhotos = [],
  allowPhotoDownloads = false,
  bioSegments,
  creditSegments: _creditSegments,
  contacts = [],
}: AboutSectionProps) {
  const [downloadingPhotoIds, setDownloadingPhotoIds] = useState<
    ReadonlySet<string>
  >(() => new Set());
  const [showAllPressPhotos, setShowAllPressPhotos] = useState(false);

  const handleDownloadPressPhoto = useCallback(
    async (photo: PressPhoto, index: number) => {
      if (!photo.blobUrl || downloadingPhotoIds.has(photo.id)) {
        return;
      }

      setDownloadingPhotoIds(prev => {
        const next = new Set(prev);
        next.add(photo.id);
        return next;
      });

      try {
        const outcome = await downloadPressPhoto(photo, artist, index);
        if (outcome === 'blocked') {
          toast.error('Pop-up blocked. Allow pop-ups to download this photo.');
        } else if (outcome === 'opened_tab') {
          toast('Opened photo in a new tab to save.');
        }
      } finally {
        setDownloadingPhotoIds(prev => {
          const next = new Set(prev);
          next.delete(photo.id);
          return next;
        });
      }
    },
    [artist, downloadingPhotoIds]
  );

  const hasBio = Boolean(artist.tagline);
  const hasLocation = Boolean(artist.location);
  const hasHometown = Boolean(artist.hometown);
  const hasActiveSince = Boolean(artist.active_since_year);
  const uniqueGenres = genres
    ? Array.from(new Set(genres.map(genre => genre.trim()).filter(Boolean)))
    : [];
  const hasGenres = uniqueGenres.length > 0;
  const hasPressPhotos = allowPhotoDownloads && pressPhotos.length > 0;
  const hasMetadata = hasLocation || hasHometown || hasActiveSince;
  // JOV-14241: release credits live in the release menu only.
  const contactableContacts = groupAboutContactsByRole(
    contacts.filter(contact => contact.channels.length > 0)
  );
  const hasContacts = contactableContacts.length > 0;
  const contactHref = `/${encodeURIComponent(artist.handle)}?mode=contact`;

  const hasContent =
    hasBio || hasMetadata || hasGenres || hasPressPhotos || hasContacts;

  if (!hasContent) {
    return (
      <div className='py-4 text-center'>
        <p className='text-sm font-book text-on-media/50'>
          No information available yet.
        </p>
      </div>
    );
  }

  return (
    <div className='space-y-5'>
      <p className='sr-only'>About {artist.name}</p>

      {hasBio && (
        <p className='text-sm font-book leading-relaxed text-on-media/70 whitespace-pre-line'>
          {bioSegments ? (
            <EntityMentionText segments={bioSegments} />
          ) : (
            artist.tagline
          )}
        </p>
      )}

      {hasMetadata && (
        <div className='flex flex-wrap gap-x-5 gap-y-2'>
          {hasLocation && (
            <div className='flex items-center gap-2 text-app text-on-media/50'>
              <MapPin className='h-3.5 w-3.5 shrink-0' aria-hidden='true' />
              <span className='capitalize'>{artist.location}</span>
            </div>
          )}
          {hasHometown && (
            <div className='flex items-center gap-2 text-app text-on-media/50'>
              <Home className='h-3.5 w-3.5 shrink-0' aria-hidden='true' />
              <span className='capitalize'>From {artist.hometown}</span>
            </div>
          )}
          {hasActiveSince && (
            <div className='flex items-center gap-2 text-app text-on-media/50'>
              <Calendar className='h-3.5 w-3.5 shrink-0' aria-hidden='true' />
              <span className='tabular-nums'>
                Active since {artist.active_since_year}
              </span>
            </div>
          )}
        </div>
      )}

      {hasGenres && (
        <div className='flex flex-wrap gap-2'>
          {uniqueGenres.map(genre => {
            return (
              <span
                key={genre}
                className='rounded-full border border-(--profile-status-pill-border) bg-(--profile-status-pill-bg) px-3 py-1 text-2xs font-caption capitalize text-(--profile-status-pill-fg)'
              >
                {genre}
              </span>
            );
          })}
        </div>
      )}

      {hasContacts && (
        <div data-testid='profile-about-contacts'>
          <h2 className='mb-2 text-balance text-app font-caption text-on-media/70'>
            Booking &amp; Contact
          </h2>
          <ul className='flex flex-col gap-1'>
            {contactableContacts.map(({ id, roleLabel, subtitle }) => {
              return (
                <li key={id}>
                  <Link
                    href={contactHref}
                    prefetch={false}
                    className='group inline-flex min-h-11 max-w-full flex-col items-start justify-center gap-0.5 text-left'
                  >
                    <span className='text-sm font-semibold text-on-media/80 underline-offset-4 group-hover:underline'>
                      {roleLabel}
                    </span>
                    {subtitle ? (
                      <span className='text-xs text-on-media/50'>
                        {subtitle}
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {hasPressPhotos && (
        <div data-testid='profile-about-press-photos'>
          <div className='mb-3 flex items-center justify-between gap-3'>
            <h2 className='text-balance text-app font-caption text-on-media/70'>
              Press Photos
            </h2>
          </div>

          <div className='grid gap-3 grid-cols-2'>
            {(showAllPressPhotos
              ? pressPhotos
              : pressPhotos.slice(0, INITIAL_PRESS_PHOTOS_VISIBLE)
            ).map((photo, index) => {
              const isDownloading = downloadingPhotoIds.has(photo.id);
              const photoName =
                photo.originalFilename ?? `press photo ${index + 1}`;
              return (
                <div key={photo.id} className='overflow-hidden rounded-xl'>
                  <div className='relative aspect-[4/5]'>
                    <ImageWithFallback
                      src={photo.mediumUrl ?? photo.smallUrl ?? photo.blobUrl}
                      alt={
                        photo.originalFilename ??
                        `${artist.name} press photo ${index + 1}`
                      }
                      fill
                      sizes='(max-width: 640px) 50vw, 33vw'
                      loading={index < 2 ? 'eager' : 'lazy'}
                      className='object-cover'
                      fallbackVariant='avatar'
                      fallbackClassName='bg-surface-2'
                    />
                    {/* Download button — flat icon, circle on hover */}
                    <PlainButton
                      type='button'
                      disabled={!photo.blobUrl || isDownloading}
                      aria-busy={isDownloading || undefined}
                      onClick={() => {
                        void handleDownloadPressPhoto(photo, index);
                      }}
                      className='press absolute bottom-2 right-2 flex h-8 w-8 items-center justify-center rounded-full before:absolute before:left-1/2 before:top-1/2 before:size-11 before:-translate-x-1/2 before:-translate-y-1/2 text-on-media/60 hover:bg-ink-on-media/40 hover:text-on-media/90 disabled:cursor-not-allowed disabled:opacity-50'
                      aria-label={
                        isDownloading
                          ? `Downloading ${photoName}`
                          : `Download ${photoName}`
                      }
                    >
                      {isDownloading ? (
                        <Loader2
                          className='h-4 w-4 animate-spin motion-reduce:animate-none'
                          aria-hidden='true'
                        />
                      ) : (
                        <Download className='h-4 w-4' aria-hidden='true' />
                      )}
                    </PlainButton>
                  </div>
                </div>
              );
            })}
          </div>
          {pressPhotos.length > INITIAL_PRESS_PHOTOS_VISIBLE && (
            <div className='mt-3 flex justify-center'>
              <PlainButton
                type='button'
                onClick={() => setShowAllPressPhotos(prev => !prev)}
                className='press inline-flex min-h-11 items-center rounded-full px-4 text-xs font-medium text-on-media/70 hover:text-on-media'
              >
                {showAllPressPhotos
                  ? 'Show fewer photos'
                  : `Show all ${pressPhotos.length} photos`}
              </PlainButton>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

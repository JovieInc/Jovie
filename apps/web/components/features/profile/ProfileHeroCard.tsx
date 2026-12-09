'use client';

import { Button } from '@jovie/ui';
import { Bell, Check, Play, Share2, Ticket } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { ImageWithFallback } from '@/components/atoms/ImageWithFallback';
import { SocialLink } from '@/components/molecules/SocialLink';
import { BASE_URL } from '@/constants/app';
import { PROFILE_HERO_COMPOSITION_CLASSNAME } from '@/lib/profile/composition';
import { isDefaultAvatarUrl } from '@/lib/utils/dsp-images';
import type { Artist, LegacySocialLink } from '@/types/db';

type HeroRelease = {
  readonly title: string;
  readonly artworkUrl: string | null;
  readonly releaseDate: Date | string | null;
  readonly releaseType: string;
};

interface ArtistHeroProps {
  readonly artist: Artist;
  readonly heroImageUrl?: string | null;
  readonly latestRelease?: HeroRelease | null;
  readonly primaryAction?: {
    readonly label: string;
    readonly href?: string | null;
    readonly external?: boolean;
    readonly onClick?: () => void;
    readonly ariaLabel?: string;
  } | null;
  readonly onPlayClick: () => void;
  readonly onBellClick: () => void;
  readonly spotlightLabel?: string | null;
  readonly spotlightValue?: string | null;
  readonly primaryActionKind?: 'tickets' | 'listen' | 'subscribe';
  readonly socialLinks?: LegacySocialLink[];
  readonly compact?: boolean;
}

const dateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  day: 'numeric',
});

function getReleaseEyebrow(release: HeroRelease | null | undefined) {
  if (!release?.releaseDate) return null;

  const releaseDate = new Date(release.releaseDate);
  const now = new Date();
  const msUntilRelease = releaseDate.getTime() - now.getTime();
  const daysSinceRelease =
    (now.getTime() - releaseDate.getTime()) / (1000 * 60 * 60 * 24);

  if (msUntilRelease > 0) return `Coming ${dateFormatter.format(releaseDate)}`;
  if (daysSinceRelease <= 14) return 'Out now';
  return 'Latest release';
}

export function ArtistHero({
  artist,
  heroImageUrl,
  latestRelease,
  primaryAction,
  onPlayClick,
  onBellClick,
  spotlightLabel,
  spotlightValue,
  primaryActionKind = 'listen',
  socialLinks = [],
  compact = false,
}: ArtistHeroProps) {
  const eyebrow = getReleaseEyebrow(latestRelease);
  const [shareSuccess, setShareSuccess] = useState(false);
  const shareTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fallbackHeroImageUrl = heroImageUrl ?? artist.image_url;
  const resolvedHeroImageUrl = isDefaultAvatarUrl(fallbackHeroImageUrl)
    ? null
    : fallbackHeroImageUrl;

  const handleShare = useCallback(async () => {
    const profileUrl = `${BASE_URL}/${artist.handle}`;
    const shareData = { title: artist.name, url: profileUrl };

    try {
      if (typeof navigator.share === 'function') {
        await navigator.share(shareData);
      } else {
        await navigator.clipboard.writeText(profileUrl);
      }
      setShareSuccess(true);
      if (shareTimeoutRef.current) clearTimeout(shareTimeoutRef.current);
      shareTimeoutRef.current = setTimeout(() => setShareSuccess(false), 2000);
    } catch (error) {
      // AbortError = user cancelled share sheet, do nothing
      if (error instanceof Error && error.name === 'AbortError') return;
      // Fallback: try clipboard if share failed for another reason
      try {
        await navigator.clipboard.writeText(profileUrl);
        setShareSuccess(true);
        if (shareTimeoutRef.current) clearTimeout(shareTimeoutRef.current);
        shareTimeoutRef.current = setTimeout(
          () => setShareSuccess(false),
          2000
        );
      } catch {
        // Silent failure — no toast, no error state
      }
    }
  }, [artist.handle, artist.name]);

  const heroPearlClassName =
    'border border-glass-edge bg-glass-surface backdrop-blur-2xl';
  const primaryActionClassName = 'inline-flex items-center justify-center';
  // A link cannot be a Button: it keeps the hero pearl fill explicitly so the
  // in-app CTA and the external CTA stay one visual control.
  const primaryActionLinkClassName =
    'inline-flex items-center justify-center rounded-full bg-(--profile-pearl-primary-bg) px-5 py-3 text-mid font-semibold tracking-[-0.015em] text-(--profile-pearl-primary-fg) shadow-md transition-opacity duration-slow hover:opacity-94 active:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-transparent';

  return (
    // Composition rule (#11899, lib/profile/composition.ts): the hero keeps a
    // fixed 16/7 crop with a 240px floor — height derives from width, never
    // from viewport or content flow. The fill image crops, never squashes.
    <section
      className={`relative w-full overflow-hidden md:rounded-t-3xl ${PROFILE_HERO_COMPOSITION_CLASSNAME}`}
      data-testid='profile-header'
    >
      <div className='absolute inset-0'>
        <ImageWithFallback
          src={resolvedHeroImageUrl}
          alt=''
          fill
          priority={true}
          sizes='(max-width: 767px) 100vw, 620px'
          className='object-cover object-center md:scale-[1.02]'
          fallbackVariant='avatar'
          fallbackClassName='bg-surface-2'
        />
      </div>

      <div
        className='pointer-events-none absolute inset-0'
        style={{
          backgroundImage:
            'radial-gradient(circle at 50% 16%, color-mix(in oklab, var(--color-on-media) 18%, transparent), transparent 28%)',
        }}
      />
      <div className='pointer-events-none absolute inset-0 bg-gradient-to-t from-bg-page via-bg-page/55 via-40% to-transparent' />
      <div className='pointer-events-none absolute inset-0 bg-gradient-to-t from-bg-page via-bg-page/45 via-20% to-transparent' />

      <div className='relative flex h-full flex-col justify-between px-5 pb-6 pt-[max(env(safe-area-inset-top),1rem)] md:px-7 md:pb-8 md:pt-6'>
        <div className='flex justify-between gap-3'>
          <div className='flex items-start gap-2'>
            {spotlightLabel && spotlightValue ? (
              <div className={`${heroPearlClassName} rounded-full px-3.5 py-2`}>
                <span className='block text-[0.72rem] font-semibold tracking-wide text-on-media/60'>
                  {spotlightLabel}
                </span>
                <span className='mt-0.5 block text-app font-semibold tracking-[-0.015em] text-on-media/90 md:text-sm'>
                  {spotlightValue}
                </span>
              </div>
            ) : null}
          </div>

          <div className='flex items-center gap-2'>
            {socialLinks.map(link => (
              <SocialLink
                key={link.id}
                link={link}
                handle={artist.handle}
                artistName={artist.name}
              />
            ))}
            <Button
              type='button'
              variant='frosted'
              onClick={handleShare}
              size='md'
              className='shrink-0'
              aria-label={
                shareSuccess
                  ? `Copied ${artist.name}'s profile link`
                  : `Share ${artist.name}'s profile`
              }
            >
              {shareSuccess ? (
                <Check className='mr-2 h-4 w-4' aria-hidden='true' />
              ) : (
                <Share2 className='mr-2 h-4 w-4' aria-hidden='true' />
              )}
              <span className='sr-only md:not-sr-only md:inline'>
                {shareSuccess ? 'Copied' : 'Share'}
              </span>
            </Button>
            <Button
              type='button'
              variant='frosted'
              onClick={onBellClick}
              size='md'
              className='shrink-0'
              aria-label={`Notify — Manage alerts for ${artist.name}`}
            >
              <Bell className='mr-2 h-4 w-4' aria-hidden='true' />
              <span className='sr-only md:not-sr-only md:inline'>Notify</span>
            </Button>
          </div>
        </div>

        <div className='mt-auto max-w-lg space-y-4 md:space-y-5'>
          <div className='flex items-start justify-between gap-4'>
            <div className='min-w-0 space-y-2 text-left'>
              {eyebrow ? (
                <span className='block text-xs font-semibold tracking-wide text-on-media/60'>
                  {eyebrow}
                </span>
              ) : null}

              <h1
                className={`line-clamp-3 max-w-[21rem] font-[640] tracking-[-0.065em] text-on-media md:max-w-[30rem] md:text-[3.5rem] md:leading-[0.94] ${
                  compact ? 'text-[2.25rem]' : 'text-[2.65rem]'
                }`}
              >
                {artist.name}
              </h1>
            </div>

            <Button
              type='button'
              variant='frosted'
              size='md'
              onClick={onPlayClick}
              className='shrink-0'
              aria-label={`Play — Listen to ${artist.name}`}
            >
              <Play className='mr-2 h-4 w-4 fill-current' aria-hidden='true' />
              Play
            </Button>
          </div>

          <div className='flex flex-wrap items-center gap-3'>
            {primaryAction
              ? (() => {
                  const content = (
                    <>
                      {primaryActionKind === 'tickets' ? (
                        <Ticket className='mr-2 h-4 w-4' aria-hidden='true' />
                      ) : null}
                      {primaryAction.label || 'Open'}
                    </>
                  );
                  const label = primaryAction.ariaLabel
                    ? `${primaryAction.label || 'Open'} — ${primaryAction.ariaLabel}`
                    : primaryAction.label || 'Open';

                  return primaryAction.href ? (
                    <a
                      href={primaryAction.href}
                      target={primaryAction.external ? '_blank' : undefined}
                      rel={
                        primaryAction.external
                          ? 'noopener noreferrer'
                          : undefined
                      }
                      onClick={
                        primaryAction.external
                          ? undefined
                          : primaryAction.onClick
                      }
                      aria-label={label}
                      className={primaryActionLinkClassName}
                    >
                      {content}
                    </a>
                  ) : (
                    <Button
                      type='button'
                      variant='primary'
                      size='lg'
                      onClick={primaryAction.onClick}
                      aria-label={label}
                      className={primaryActionClassName}
                    >
                      {content}
                    </Button>
                  );
                })()
              : null}
          </div>
        </div>
      </div>
    </section>
  );
}

/** @deprecated Use ArtistHero instead */
export const ProfileHeroCard = ArtistHero;

import Link from 'next/link';
import type { ReactNode } from 'react';
import { SocialIcon } from '@/components/atoms/SocialIcon';
import { VerifiedBadge } from '@/components/atoms/VerifiedBadge';
import { cn } from '@/lib/utils';
import {
  publicLinkAriaLabel,
  publicPlatformDisplayName,
  sanitizePublicHref,
} from '@/lib/utils/public-url';
import type { LegacySocialLink } from '@/types/db';
import { DesktopSurfaceImage } from './DesktopSurfaceImage';
import { ProfileWebsiteLinks } from './ProfileWebsiteLinks';
import type { ProfileBannerImage } from './profile-desktop-banner';

interface ProfileDesktopHeroProps {
  /** Already verified wide by resolveVerifiedProfileBanner; null for none. */
  readonly banner: ProfileBannerImage | null;
  readonly portraitUrl: string | null;
  readonly artistName: string;
  readonly isVerified: boolean;
  readonly profileHref: string;
  readonly subtitle: string;
  readonly primaryAction?: ReactNode;
  readonly socialLinks: readonly LegacySocialLink[];
}

/**
 * Adaptive desktop profile hero (Tim, 2026-12-23, JOV-17937): people are
 * circular, artwork is square. A verified wide banner fills the container;
 * without one the hero is a circular portrait beside the name, never a
 * portrait cropped into a banner. Nothing sits on the photo (DESIGN.md:
 * never cover a face or a person).
 */
export function ProfileDesktopHero({
  banner,
  portraitUrl,
  artistName,
  isVerified,
  profileHref,
  subtitle,
  primaryAction,
  socialLinks,
}: ProfileDesktopHeroProps) {
  return (
    <header
      className='flex min-w-0 flex-col gap-6'
      data-testid='profile-desktop-identity'
      data-hero={banner ? 'banner' : 'portrait'}
    >
      {banner ? (
        <div
          className='relative h-56 w-full min-w-0 overflow-hidden rounded-3xl bg-surface-2'
          data-testid='profile-desktop-hero-banner'
          aria-hidden='true'
        >
          <DesktopSurfaceImage
            src={banner.url}
            alt=''
            sizes='(max-width: 1240px) 100vw, 1200px'
            className='object-cover object-center'
            fallbackVariant='generic'
            fallbackClassName='bg-surface-2'
          />
        </div>
      ) : null}

      <div className='flex min-w-0 items-center gap-6'>
        <div
          className={cn(
            'relative shrink-0 overflow-hidden rounded-full bg-surface-2',
            banner ? 'size-24' : 'size-40'
          )}
          data-testid='profile-desktop-cover'
          data-shape='circle'
          aria-hidden='true'
        >
          <DesktopSurfaceImage
            src={portraitUrl}
            alt=''
            sizes={banner ? '96px' : '160px'}
            className='rounded-full object-cover object-center'
            fallbackVariant='avatar'
            fallbackClassName='rounded-full bg-surface-2'
          />
        </div>

        <section
          className='min-w-0 flex-1 space-y-3'
          data-testid='profile-desktop-caption'
        >
          <div className='space-y-1'>
            <div className='flex min-w-0 items-start gap-2'>
              <Link
                href={profileHref}
                data-testid='profile-header'
                className='inline-flex min-w-0 max-w-full rounded-md text-4xl font-semibold leading-tight tracking-tight text-primary-token focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-transparent'
              >
                <span className='min-w-0 line-clamp-2 wrap-anywhere'>
                  {artistName}
                </span>
              </Link>
              {isVerified ? (
                <VerifiedBadge size='lg' className='mt-2.5 shrink-0' />
              ) : null}
            </div>
            <p className='line-clamp-2 wrap-anywhere text-base text-secondary-token'>
              {subtitle}
            </p>
          </div>

          <div
            className='flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden'
            data-testid='profile-desktop-action-row'
          >
            {primaryAction ? (
              <div className='mr-2 shrink-0'>{primaryAction}</div>
            ) : null}
            {socialLinks.map(link => {
              if (!link.platform) return null;
              const href = sanitizePublicHref(link.url);
              if (!href) return null;
              const label = publicLinkAriaLabel(
                artistName,
                link.platform,
                publicPlatformDisplayName(link.platform)
              );
              return (
                <a
                  key={link.id}
                  href={href}
                  target='_blank'
                  rel='noopener noreferrer'
                  className='inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-secondary-token transition-colors duration-subtle hover:text-primary-token focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-transparent'
                  aria-label={label}
                  title={label}
                >
                  <SocialIcon platform={link.platform} className='h-5 w-5' />
                </a>
              );
            })}
          </div>
          <ProfileWebsiteLinks />
        </section>
      </div>
    </header>
  );
}

'use client';

import { PlainButton } from '@jovie/ui';
import { Bell, Check, UserRound } from 'lucide-react';
import Link from 'next/link';
import {
  type MouseEvent,
  type ReactNode,
  useContext,
  useSyncExternalStore,
  ViewTransition,
} from 'react';
import { SocialIcon } from '@/components/atoms/SocialIcon';
import { VerifiedBadge } from '@/components/atoms/VerifiedBadge';
import { EntityHeaderThumbnail } from '@/components/molecules/drawer/EntityHeader';
import { HOSTNAME, PUBLIC_DISPLAY_HOST } from '@/constants/domains';
import {
  artistAvatarTransitionName,
  artistTitleTransitionName,
} from '@/lib/motion/view-transition-names';
import { cn } from '@/lib/utils';
import {
  publicLinkAriaLabel,
  publicPlatformDisplayName,
  sanitizePublicHref,
} from '@/lib/utils/public-url';
import type { LegacySocialLink } from '@/types/db';
import { ProfileExampleLink, ProfileIllustration } from './ProfileIllustration';

// The profile WKWebView sets this layout hint once before the document loads.
// It grants no privileges. Keep the server snapshot identical for hydration.
const subscribeToDocument = () => () => {};
const hasProfileBack = () =>
  'jovieProfileBack' in window && window.jovieProfileBack === true;

// The dock portrait also names the artist for screen readers.
export function CompactArtistIdentity({
  name,
  imageUrl,
}: Pick<ProfileIdentityHeaderProps, 'name' | 'imageUrl'>) {
  const nativeBack = useSyncExternalStore(
    subscribeToDocument,
    hasProfileBack,
    () => false
  );
  // Hold the slot under the native 44pt back button without a second button
  // or thumbnail beneath it.
  if (nativeBack) {
    return (
      <span
        inert
        className='profile-compact-artist invisible size-11 shrink-0'
        data-testid='profile-compact-artist'
      />
    );
  }
  return (
    <PlainButton
      type='button'
      aria-label={`Back to top, ${name}`}
      onClick={event => {
        event.currentTarget
          .closest('[data-public-phone]')
          ?.querySelector('.profile-content-scroll-region')
          ?.scrollTo({
            top: 0,
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)')
              .matches
              ? 'instant'
              : 'smooth',
          });
      }}
      className='profile-compact-artist flex size-11 shrink-0 items-center pl-1 text-on-media'
      data-testid='profile-compact-artist'
    >
      <EntityHeaderThumbnail
        variant='person'
        name={name}
        alt=''
        src={imageUrl}
        size={32}
        sizes='32px'
        className='size-8 shrink-0'
      />
    </PlainButton>
  );
}

type SocialDestination = Pick<LegacySocialLink, 'id' | 'platform' | 'url'>;

export interface ProfileIdentityHeaderProps<
  T extends SocialDestination = LegacySocialLink,
> {
  readonly name: string;
  readonly nameLabel?: ReactNode;
  readonly portraitVariant?: 'person' | 'company';
  readonly primaryLink?: { readonly href: string; readonly label: string };
  readonly handle: string;
  readonly imageUrl: string | null;
  readonly isVerified?: boolean;
  readonly profileHref: string;
  readonly listenHref?: string;
  readonly isListenActive?: boolean;
  readonly onListenClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
  /** Opens the fan subscribe flow. When set, Get Alerts is the primary. */
  readonly onGetUpdatesClick?: () => void;
  /** The viewer already gets updates; the primary reads as a manage state. */
  readonly isSubscribed?: boolean;
  /** Listen fallback only: false when there is nowhere to listen. */
  readonly hasListenDestination?: boolean;
  readonly socialLinks?: readonly T[];
  readonly onSocialClick?: (link: T) => void;
  /** `p` for previews and embeds that must not add a second page h1. */
  readonly headingAs?: 'h1' | 'p';
  readonly headingTestId?: string;
  /** Priority-load the portrait when it is the page's first image. */
  readonly imagePriority?: boolean;
  readonly className?: string;
  readonly publicPhone?: boolean;
}

const PILL_FACE_CLASS_NAME =
  'profile-glass-pill profile-glass-pill--flat flex h-7 w-full items-center justify-center gap-1.5 text-mid font-medium leading-none transition-colors duration-subtle group-hover:bg-interactive-hover group-has-focus-visible:ring-2 group-has-focus-visible:ring-focus';

/**
 * 44px hit slot for the 28px pill face. The trigger is a plain layout-only
 * overlay button — the canonical Button's ghost hover fill would paint the
 * full slot and render the control larger than its 28px rest state. The pill
 * face owns the rest-state look and, via group-has, the focus ring (a ring on the pill, not a rectangle on the 44px slot).
 */
const PILL_HIT_SLOT_CLASS_NAME =
  'group relative flex h-11 min-w-0 flex-1 touch-manipulation items-center';
const PILL_HIT_OVERLAY_CLASS_NAME =
  'absolute inset-0 cursor-pointer rounded-md focus-visible:outline-none';

const SOCIAL_ICON_CLASS_NAME =
  'inline-flex h-11 w-11 shrink-0 touch-manipulation items-center justify-center rounded-full text-tertiary-token transition-colors duration-subtle hover:text-primary-token focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus';

export function ProfileIdentityHeader<
  T extends SocialDestination = LegacySocialLink,
>({
  name,
  nameLabel,
  portraitVariant = 'person',
  primaryLink,
  handle,
  imageUrl,
  isVerified = false,
  profileHref,
  listenHref,
  isListenActive = false,
  onListenClick,
  onGetUpdatesClick,
  isSubscribed = false,
  hasListenDestination = true,
  socialLinks = [],
  onSocialClick,
  headingAs: Heading = 'h1',
  headingTestId,
  imagePriority = false,
  publicPhone = false,
  className,
}: Readonly<ProfileIdentityHeaderProps<T>>) {
  const displayHost = useContext(ProfileIllustration)
    ? PUBLIC_DISPLAY_HOST
    : HOSTNAME;
  const renderedSocialLinks = socialLinks.flatMap(link => {
    if (!link.platform) return [];
    const href = sanitizePublicHref(link.url);
    return href ? [{ link, href, platform: link.platform }] : [];
  });

  if (primaryLink) {
    return (
      <div
        className={cn('flex flex-col items-center text-center', className)}
        data-testid='profile-identity-header'
      >
        <ViewTransition
          name={artistAvatarTransitionName(handle)}
          share='jovie-morph'
          default='none'
        >
          <EntityHeaderThumbnail
            variant={portraitVariant}
            name={name}
            alt=''
            src={imageUrl}
            size={96}
            priority={imagePriority}
            sizes='(max-width: 767px) 96px, (min-width: 1024px) 320px, 80px'
            verified={isVerified}
            className='size-24'
            data-testid='profile-identity-portrait'
          />
        </ViewTransition>
        <ViewTransition
          name={artistTitleTransitionName(handle)}
          share='jovie-morph'
          default='none'
        >
          <Heading
            className='mt-1.5 min-w-0 max-w-full'
            data-testid={headingTestId}
          >
            <ProfileExampleLink
              href={profileHref}
              prefetch={false}
              className='flex min-h-11 min-w-0 flex-wrap items-center justify-center rounded-md text-(length:--house-name-size) font-normal leading-8 tracking-tight text-primary-token focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus'
              data-testid='profile-identity-link'
            >
              <span className='min-w-0 truncate' title={name}>
                {name}
              </span>
              {nameLabel ? <> {nameLabel}</> : null}
            </ProfileExampleLink>
          </Heading>
        </ViewTransition>
        <p
          className='max-w-full truncate text-sm leading-5 text-tertiary-token'
          data-testid='profile-identity-handle'
        >
          {`${displayHost}/${handle}`}
        </p>
        <div
          className='mt-2 flex min-h-11 w-full flex-wrap items-center justify-center gap-2'
          data-testid='profile-identity-actions'
        >
          <a
            href={primaryLink.href}
            className='flex min-h-11 min-w-0 flex-auto items-center justify-center rounded-full bg-primary-token px-3 py-2 text-sm font-semibold text-(--noir-ion-canvas) wrap-anywhere hover:opacity-90 focus-visible:ring-2 focus-visible:ring-focus'
          >
            {primaryLink.label}
          </a>
          {renderedSocialLinks.length > 0 ? (
            <div
              className='flex min-w-0 items-center gap-2'
              data-testid='profile-identity-social-row'
            >
              {renderedSocialLinks.map(({ link, href, platform }) => (
                <a
                  key={link.id}
                  href={href}
                  target='_blank'
                  rel='noopener noreferrer'
                  onClick={() => onSocialClick?.(link)}
                  className={cn(
                    SOCIAL_ICON_CLASS_NAME,
                    'bg-on-media/10 text-primary-token'
                  )}
                  aria-label={publicLinkAriaLabel(
                    name,
                    platform,
                    publicPlatformDisplayName(platform)
                  )}
                >
                  <SocialIcon platform={platform} className='h-5 w-5' />
                </a>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  const actionLabel = isSubscribed ? 'Alerts On' : 'Get Alerts';
  const copy = (
    <>
      <ViewTransition
        name={artistTitleTransitionName(handle)}
        share='jovie-morph'
        default='none'
      >
        <Heading
          className={cn('min-w-0 max-w-full', !publicPhone && 'mt-1.5')}
          data-testid={headingTestId}
        >
          <ProfileExampleLink
            href={profileHref}
            prefetch={false}
            className='flex min-h-11 min-w-0 items-center justify-center rounded-md text-2xl font-normal leading-8 tracking-tight text-primary-token focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus'
            data-long={
              publicPhone && name.trim().length > 16 ? 'true' : undefined
            }
            data-testid='profile-identity-link'
          >
            <span
              className={cn('min-w-0', !publicPhone && 'truncate')}
              title={name}
            >
              {name}
            </span>
          </ProfileExampleLink>
        </Heading>
      </ViewTransition>
      <p
        className='max-w-full truncate text-sm leading-5 text-tertiary-token'
        data-testid='profile-identity-handle'
      >
        {`${displayHost}/${handle}`}
      </p>

      <div
        className='mt-2 flex min-h-11 w-full items-center gap-2'
        data-testid='profile-identity-actions'
      >
        {onGetUpdatesClick ? (
          <div className={PILL_HIT_SLOT_CLASS_NAME}>
            <span aria-hidden='true' className={PILL_FACE_CLASS_NAME}>
              {isSubscribed ? (
                <Check className='h-3.5 w-3.5' aria-hidden='true' />
              ) : (
                <Bell className='h-3.5 w-3.5' aria-hidden='true' />
              )}
              {actionLabel}
            </span>
            <PlainButton
              type='button'
              aria-label={actionLabel}
              onClick={onGetUpdatesClick}
              className={PILL_HIT_OVERLAY_CLASS_NAME}
              data-testid='profile-identity-get-updates'
              data-subscribed={isSubscribed ? 'true' : undefined}
            />
          </div>
        ) : hasListenDestination && listenHref ? (
          <Link
            href={listenHref}
            prefetch={false}
            onClick={onListenClick}
            aria-current={isListenActive ? 'page' : undefined}
            className='group flex h-11 min-w-0 flex-1 touch-manipulation items-center focus-visible:outline-none'
            data-testid='profile-identity-listen'
          >
            <span className={PILL_FACE_CLASS_NAME}>Listen</span>
          </Link>
        ) : null}

        {renderedSocialLinks.length > 0 ? (
          <div
            className='flex min-w-0 flex-1 items-center justify-around'
            data-testid='profile-identity-social-row'
          >
            {renderedSocialLinks.map(({ link, href, platform }) => (
              <a
                key={link.id}
                href={href}
                target='_blank'
                rel='noopener noreferrer'
                onClick={() => onSocialClick?.(link)}
                className={SOCIAL_ICON_CLASS_NAME}
                aria-label={publicLinkAriaLabel(
                  name,
                  platform,
                  publicPlatformDisplayName(platform)
                )}
              >
                <SocialIcon platform={platform} className='h-5 w-5' />
              </a>
            ))}
          </div>
        ) : null}
      </div>
    </>
  );

  return (
    <div
      className={cn(
        'flex flex-col items-center text-center',
        publicPhone && 'profile-phone-identity profile-lead',
        className
      )}
      data-testid='profile-identity-header'
    >
      <ViewTransition
        name={artistAvatarTransitionName(handle)}
        share='jovie-morph'
        default='none'
      >
        {publicPhone && !imageUrl ? (
          <div
            className='profile-lead-media md:size-20 relative flex shrink-0 items-center justify-center rounded-full bg-surface-2 text-tertiary-token'
            data-testid='profile-identity-portrait'
          >
            <UserRound
              className='size-10'
              strokeWidth={1.5}
              aria-hidden='true'
            />
            {isVerified ? (
              <span className='absolute -bottom-0.5 -right-0.5'>
                <VerifiedBadge size='lg' />
              </span>
            ) : null}
          </div>
        ) : (
          <EntityHeaderThumbnail
            variant='person'
            name={name}
            alt=''
            src={imageUrl}
            size={publicPhone ? 120 : 80}
            priority={imagePriority}
            sizes={
              publicPhone
                ? '(max-width: 359px) 96px, (max-width: 767px) 120px, (min-width: 1024px) 320px, 80px'
                : '(min-width: 1024px) 320px, 80px'
            }
            verified={isVerified}
            className={
              publicPhone
                ? 'profile-lead-media md:max-h-20 md:max-w-20'
                : 'h-20 w-20'
            }
            data-testid='profile-identity-portrait'
          />
        )}
      </ViewTransition>

      {publicPhone && imageUrl ? (
        <div
          className='profile-phone-backdrop profile-head-shade md:hidden'
          aria-hidden='true'
        >
          <EntityHeaderThumbnail
            variant='person'
            src={imageUrl}
            alt=''
            size={96}
            sizes='96px'
            className='min-h-full min-w-full'
          />
        </div>
      ) : null}
      {publicPhone ? (
        <div className='profile-lead-copy md:contents'>{copy}</div>
      ) : (
        copy
      )}
    </div>
  );
}

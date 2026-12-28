'use client';

import { PlainButton } from '@jovie/ui';
import { Bell, Check } from 'lucide-react';
import Link from 'next/link';
import {
  type MouseEvent,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useSyncExternalStore,
  ViewTransition,
} from 'react';
import { SocialIcon } from '@/components/atoms/SocialIcon';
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

// Reserve the left side throughout the scroll so the actions never move.
export function CompactArtistIdentity({
  name,
  imageUrl,
}: Pick<ProfileIdentityHeaderProps, 'name' | 'imageUrl'>) {
  const nativeBack = useSyncExternalStore(
    subscribeToDocument,
    hasProfileBack,
    () => false
  );
  const identity = useRef<HTMLElement | null>(null);
  const setIdentity = (node: HTMLElement | null) => {
    identity.current = node;
  };
  useEffect(() => {
    const node = identity.current;
    const bar = node?.closest('header');
    const root = bar?.closest<HTMLElement>('[data-public-phone]');
    const scroller = root?.querySelector('.profile-content-scroll-region');
    const title = scroller?.querySelector(
      '[data-testid="profile-identity-link"]'
    );
    if (
      !root ||
      !bar ||
      !scroller ||
      !title ||
      scroller.querySelector('.profile-tab-strip')
    )
      return;
    if (typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        if (
          !entry.isIntersecting &&
          entry.boundingClientRect.bottom <= (entry.rootBounds?.top ?? 0)
        ) {
          root.dataset.dock = 'single';
        } else {
          delete root.dataset.dock;
        }
      },
      { root: scroller, rootMargin: `-${bar.offsetHeight}px 0px 0px` }
    );
    observer.observe(title);
    return () => {
      observer.disconnect();
      delete root.dataset.dock;
    };
  }, []);
  // Keep the header anchor for the single-pane observer, without a second
  // button or thumbnail underneath the native 44pt target.
  if (nativeBack) {
    return (
      <span
        ref={setIdentity}
        inert
        className='invisible h-11 min-w-11 flex-1'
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
      ref={setIdentity}
      className='profile-compact-artist flex h-11 min-w-0 flex-1 items-center gap-3 pl-1 pr-3 text-base text-on-media'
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
      <span className='truncate'>{name}</span>
    </PlainButton>
  );
}

/**
 * Jovie profile identity header (Pen y1PaMa / VpRf5 / MvmY2 / p0Jia): a
 * portrait with a small verified check glyph, the name, the jov.ie
 * handle, then one row with the flat frosted primary action and the social
 * icons. Every control keeps a 44px hit area; the pill face is 40px on public phones.
 *
 * Primary action (Tim, 2026-09-26): "Get Updates" opens the fan subscribe
 * flow whenever the profile accepts fans. There is no secondary Listen
 * action: songs carry their own Listen buttons. Profiles that cannot take
 * fans keep Listen as the primary pill when there is somewhere to listen.
 */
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
  /** Opens the fan subscribe flow. When set, Get Updates is the primary. */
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

  return (
    <div
      className={cn(
        'flex flex-col items-center text-center',
        publicPhone && !primaryLink && 'profile-phone-identity',
        className
      )}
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
          size={publicPhone ? 96 : 80}
          priority={imagePriority}
          sizes={
            publicPhone
              ? '(max-width: 767px) 96px, (min-width: 1024px) 320px, 80px'
              : '(min-width: 1024px) 320px, 80px'
          }
          verified={isVerified}
          className={
            primaryLink
              ? 'size-24'
              : publicPhone
                ? 'size-24 md:max-h-20 md:max-w-20'
                : 'h-20 w-20'
          }
          data-testid='profile-identity-portrait'
        />
      </ViewTransition>

      {publicPhone && !primaryLink && imageUrl ? (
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
            className={cn(
              'flex min-h-11 min-w-0 items-center justify-center rounded-md text-2xl font-normal leading-8 tracking-tight text-primary-token focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
              primaryLink && 'flex-wrap text-(length:--house-name-size)'
            )}
            data-testid='profile-identity-link'
          >
            <span className='min-w-0 truncate' title={name}>
              {name}
            </span>
            {nameLabel && <> {nameLabel}</>}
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
        className={cn(
          'mt-2 flex min-h-11 w-full items-center gap-2',
          primaryLink && 'flex-wrap justify-center'
        )}
        data-testid='profile-identity-actions'
      >
        {primaryLink ? (
          <a
            href={primaryLink.href}
            className='flex min-h-11 min-w-0 flex-auto items-center justify-center rounded-full bg-primary-token px-3 py-2 text-sm font-semibold text-(--noir-ion-canvas) wrap-anywhere hover:opacity-90 focus-visible:ring-2 focus-visible:ring-focus'
          >
            {primaryLink.label}
          </a>
        ) : onGetUpdatesClick ? (
          <div className={PILL_HIT_SLOT_CLASS_NAME}>
            <span aria-hidden='true' className={PILL_FACE_CLASS_NAME}>
              {isSubscribed ? (
                <Check className='h-3.5 w-3.5' aria-hidden='true' />
              ) : (
                <Bell className='h-3.5 w-3.5' aria-hidden='true' />
              )}
              {isSubscribed ? 'Updates On' : 'Get Updates'}
            </span>
            <PlainButton
              type='button'
              aria-label={isSubscribed ? 'Updates On' : 'Get Updates'}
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
            className={cn(
              'flex min-w-0 items-center justify-around',
              primaryLink ? 'gap-2' : 'flex-1'
            )}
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
                  primaryLink && 'bg-on-media/10 text-primary-token'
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

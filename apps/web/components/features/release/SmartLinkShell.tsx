'use client';

/**
 * SmartLinkShell — Shared layout shell for all smart link pages
 * (release, presave, sounds, video, book). One centred column on the page with
 * no card, lit by a single hue taken from the cover.
 *
 * Extracts the duplicated cover light, hero artwork and top bar into a single reusable component.
 */

import { IconButton } from '@jovie/ui';
import { ChevronLeft } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useState,
  ViewTransition,
} from 'react';
import {
  ARTWORK_FIT_CLASSNAME,
  ArtworkFrame,
} from '@/components/atoms/ArtworkFrame';
import { Icon } from '@/components/atoms/Icon';
import {
  PublicSurfaceHeader,
  PublicSurfaceShell,
  PublicSurfaceStage,
} from '@/components/organisms/public-surface';
import { readCoverHue } from '@/lib/artwork/cover-hue';
import { Mark } from '@/lib/brand/primitives';
import { withoutReleaseKey } from '@/lib/share/without-release-key';
import { cn } from '@/lib/utils';
import './SmartLinkShell.surface.css';

/** Shared menu item styling for smart link and profile drawers */
export const SMART_LINK_MENU_ICON_CLASS = 'size-5 text-secondary-token';
// Title and artist render below clean square art, never over it ("no text on
// text", docs/design-system/DETAILS.md). 24/32 title, 14/20 artist, 4px between.
export const SMART_LINK_HERO_TITLE_CLASS =
  'text-balance text-2xl font-semibold leading-8 tracking-tight text-(--color-text-tooltip)';
export const SMART_LINK_HERO_ARTIST_CLASS =
  'mt-1 block text-sm font-book leading-5 text-muted-foreground transition-colors duration-subtle hover:text-foreground';

/** Hook for the share action used across all smart link pages */
export function useSmartLinkShare(
  title: string,
  artistName: string,
  onClose?: () => void
) {
  return useCallback(async () => {
    onClose?.();
    const url = withoutReleaseKey(globalThis.location.href);
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: `${title} — ${artistName}`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
    } catch {
      // User cancelled or clipboard/share unavailable
    }
  }, [title, artistName, onClose]);
}

type SmartLinkShellBaseProps = {
  readonly centeredRelease?: boolean;
  readonly artworkUrl: string | null;
  readonly artworkAlt?: string;
  readonly children: React.ReactNode;
  /** Title, artist and meta rendered in normal flow below the square art. */
  readonly heroMeta?: React.ReactNode;
  readonly showBrandMark?: boolean;
  readonly returnHref?: string | null;
  readonly returnLabel?: string;
  /** Wraps the artwork image (e.g., for context menu). Must render a relative h-full w-full container. */
  readonly artworkWrapper?: (img: React.ReactNode) => React.ReactNode;
  /** Shared-element name for cover morph across routes (JOV-14244). */
  readonly artworkViewTransitionName?: string;
  /**
   * `square` for release art; `book` for a 2:3 book cover, centered at a
   * narrower width so the hero keeps the square layout's height.
   */
  readonly artworkShape?: 'square' | 'book';
  /**
   * Under 760px of height (in-app browsers), use a 192px cover and a tighter
   * title so the actions below stay in view. Taller screens are unchanged.
   */
  readonly compactWhenShort?: boolean;
};

type SmartLinkShellProps =
  | (SmartLinkShellBaseProps & {
      readonly showMenuButton?: true;
      readonly onMenuOpen: () => void;
    })
  | (SmartLinkShellBaseProps & {
      readonly showMenuButton: false;
      readonly onMenuOpen?: () => void;
    });

/** Hue in degrees, or `none` for a cover with no readable colour. */
type CoverLight = number | 'none';

function coverLightStyle(light: CoverLight): CSSProperties | undefined {
  if (light === 'none') return undefined;
  return { '--cover-hue': light } as CSSProperties;
}

function ArtworkFallback({ isBook }: { readonly isBook: boolean }) {
  return (
    <div className='flex h-full w-full items-center justify-center bg-surface-2'>
      <Icon
        name={isBook ? 'BookOpen' : 'AudioLines'}
        className='text-muted-foreground h-16 w-16'
        aria-hidden='true'
      />
    </div>
  );
}

function SmartLinkHeaderRightSlot({
  onMenuOpen,
  showBrandMark,
  showMenuButton,
}: {
  readonly onMenuOpen?: () => void;
  readonly showBrandMark: boolean;
  readonly showMenuButton: boolean;
}): ReactNode {
  if (showMenuButton && onMenuOpen) {
    return (
      <IconButton
        variant='secondary'
        size='md'
        onClick={onMenuOpen}
        ariaLabel='Menu'
        aria-haspopup='dialog'
      >
        <Mark size={17} className='h-4 w-4' />
      </IconButton>
    );
  }

  if (!showBrandMark) {
    return null;
  }

  return (
    <span
      className='flex h-8 w-8 items-center justify-center text-on-media/48 drop-shadow-[0_1px_4px_rgba(0,0,0,0.4)]'
      data-testid='smart-link-brand-mark'
    >
      <Mark size={17} className='h-4 w-4' />
    </span>
  );
}

export function SmartLinkShell({
  centeredRelease = false,
  artworkUrl,
  artworkAlt = 'Artwork',
  children,
  heroMeta,
  onMenuOpen,
  showBrandMark = true,
  showMenuButton = true,
  returnHref,
  returnLabel = 'Back',
  artworkWrapper,
  artworkViewTransitionName,
  artworkShape = 'square',
  compactWhenShort = false,
}: SmartLinkShellProps) {
  const isBook = artworkShape === 'book';
  const [coverLight, setCoverLight] = useState<CoverLight | null>(null);
  const artworkImage = artworkUrl ? (
    <Image
      src={artworkUrl}
      alt={artworkAlt}
      fill
      priority
      onLoad={event =>
        setCoverLight(readCoverHue(event.currentTarget) ?? 'none')
      }
      sizes={
        isBook
          ? '(max-width: 767px) 60vw, 256px'
          : '(max-width: 767px) 288px, 320px'
      }
      className={cn(
        isBook ? 'object-cover' : ARTWORK_FIT_CLASSNAME,
        'object-center'
      )}
    />
  ) : (
    <ArtworkFallback isBook={isBook} />
  );

  const artworkContent = artworkWrapper
    ? artworkWrapper(artworkImage)
    : artworkImage;
  const artworkFrame = isBook ? (
    // A cover reads as an object: lift it off the stage with a soft drop
    // shadow. ArtworkFrame strips shadows, so the shadow sits outside it.
    <div className='w-3/5 max-w-64 rounded-lg shadow-xl shadow-black/60'>
      <ArtworkFrame
        size='default'
        className='aspect-2/3 w-full ring-1 ring-inset ring-on-media/10'
        data-testid='smart-link-artwork'
        data-artwork-shape='book'
      >
        {artworkContent}
      </ArtworkFrame>
    </div>
  ) : (
    <ArtworkFrame
      size='hero'
      className={cn(
        'mx-auto aspect-square w-full max-w-72 md:max-w-80',
        compactWhenShort && '[@media(max-height:759px)]:max-w-48'
      )}
      data-testid='smart-link-artwork'
    >
      {artworkContent}
    </ArtworkFrame>
  );

  return (
    <PublicSurfaceShell
      className={cn('overflow-y-auto', centeredRelease && 'release-stage')}
    >
      {artworkUrl ? (
        <div
          className='smart-link-cover-light'
          style={coverLight === null ? undefined : coverLightStyle(coverLight)}
          data-hue={coverLight ?? undefined}
          aria-hidden='true'
          data-testid='smart-link-cover-light'
        />
      ) : null}
      {/* No card: content sits on the page, and short screens scroll the page
          so the hero cannot collapse the service reel. */}
      <PublicSurfaceStage
        frame='none'
        className={centeredRelease ? 'release-stage-frame' : undefined}
        panelClassName={cn(
          'mx-auto md:max-h-none',
          centeredRelease && 'release-column'
        )}
      >
        {/* Hero: clean square art, then title and artist in flow. No text,
            gradient or scrim ever sits on the art (DETAILS.md, no text on text). */}
        <header className='relative w-full shrink-0 pb-1'>
          <PublicSurfaceHeader
            className={
              centeredRelease
                ? 'release-navigation'
                : 'px-5 pt-[max(env(safe-area-inset-top),20px)]'
            }
            leftSlot={
              returnHref ? (
                <IconButton
                  asChild
                  variant='secondary'
                  size='md'
                  ariaLabel={returnLabel}
                >
                  <Link href={returnHref} data-testid='smart-link-back'>
                    <ChevronLeft className='h-4 w-4' />
                  </Link>
                </IconButton>
              ) : null
            }
            rightSlot={SmartLinkHeaderRightSlot({
              onMenuOpen,
              showBrandMark,
              showMenuButton,
            })}
          />

          <div
            className={cn(
              centeredRelease ? 'release-cover' : 'relative px-5 pt-4',
              isBook && 'flex justify-center'
            )}
          >
            {centeredRelease && !artworkUrl ? (
              <div className='release-horizon' aria-hidden='true'>
                <span className='release-horizon-glow' />
                <span className='release-horizon-rim' />
                <span className='release-horizon-dome' />
                <span className='release-horizon-fade release-horizon-fade-left' />
                <span className='release-horizon-fade release-horizon-fade-right' />
              </div>
            ) : artworkViewTransitionName ? (
              <ViewTransition
                name={artworkViewTransitionName}
                share='jovie-morph'
                default='none'
              >
                {artworkFrame}
              </ViewTransition>
            ) : (
              artworkFrame
            )}
          </div>

          {heroMeta ? (
            <div
              className={cn(
                centeredRelease
                  ? 'release-heading text-center'
                  : 'relative z-10 px-5 pt-6 text-center',
                compactWhenShort && '[@media(max-height:759px)]:pt-4'
              )}
            >
              {heroMeta}
            </div>
          ) : null}
        </header>

        {/* Content */}
        {children}
      </PublicSurfaceStage>
    </PublicSurfaceShell>
  );
}

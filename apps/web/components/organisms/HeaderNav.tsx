// @coverage-via apps/web/tests/unit/app/public-cta-guard.test.ts
'use client';

import './HeaderNav.css';
import { Button, PlainButton } from '@jovie/ui';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import Link from 'next/link';
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
  ViewTransition,
} from 'react';
import type { LogoVariant } from '@/components/atoms/Logo';
import { LogoLink } from '@/components/atoms/LogoLink';
import { AuthActions } from '@/components/molecules/AuthActions';
import { MobileNav } from '@/components/molecules/MobileNav';
import {
  type HeaderFlyoutMenu,
  type HeaderFlyoutMultiMenu,
  toHeaderNavEntries,
} from '@/components/organisms/headerNavEntries';
import { MarketingSignInLink } from '@/components/organisms/MarketingSignInLink';
import { LazyUserButton } from '@/components/organisms/user-button/user-button.lazy';
import { APP_ROUTES } from '@/constants/routes';
import { getHomepageFrontDoorCtaContract } from '@/data/homepageFrontDoorCta';
import { resolveMarketingAuthPrefetch } from '@/data/marketing/authEntryPrefetch';
import type { MarketingPenContractId } from '@/data/marketing/penContracts';
import type { BrandMarkSize } from '@/lib/brand/tokens';
import { SITE_HEADER_TRANSITION_NAME } from '@/lib/motion/view-transition-names';
import { cn } from '@/lib/utils';
import {
  getNavContainerVariantClass,
  getNavGroupVariantClass,
  getNavLinkVariantClass,
  shouldOpenFlyoutOnKey,
} from './header-nav-variants';
import { useMarketingNativePopover } from './use-marketing-native-popover';

export interface HeaderNavProps {
  readonly sticky?: boolean;
  readonly className?: string;
  readonly style?: React.CSSProperties;
  readonly logoSize?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  readonly logoMarkSize?: BrandMarkSize;
  readonly logoVariant?: LogoVariant;
  readonly hideNav?: boolean;
  readonly hideDesktopNav?: boolean;
  readonly containerSize?: 'sm' | 'md' | 'lg' | 'xl' | 'full' | 'homepage';
  readonly navLinks?: ReadonlyArray<HeaderNavLinkItem>;
  readonly mobileNavLinks?: ReadonlyArray<{ href: string; label: string }>;
  readonly authMode?: 'client' | 'public-static';
  readonly minimalAuth?: boolean;
  readonly minimalAuthVariant?: 'link' | 'pill';
  readonly minimalAuthLabel?: 'Sign in' | 'Log in';
  readonly includePublicLoginInMobileNav?: boolean;
  readonly publicCta?: HeaderNavCta;
  /** Marketing-glass only: render Log in without the primary CTA (invite-only homepage). */
  readonly hidePublicCta?: boolean;
  readonly presentation?: 'default' | 'homepage-embedded' | 'marketing-glass';
  readonly flyoutMenus?: readonly HeaderFlyoutMenu[];
  readonly marketingPathname?: string | null;
  readonly showContactLink?: boolean;
  readonly penContractId?: MarketingPenContractId;
  /** Replaces the logo link. Homepage only, temporary (JOV-17949). */
  readonly logo?: ReactNode;
}

/** Scroll distance (px) before the docked header fades in its glass layer. */
export const HEADER_DOCK_SCROLL_THRESHOLD_PX = 8;

/**
 * Tracks whether the page has scrolled past the dock threshold. Prefers an
 * IntersectionObserver on a top-of-document sentinel (no per-frame scroll
 * work); falls back to a passive scroll listener where IO is unavailable.
 */
function useDockScrolled(enabled: boolean) {
  const sentinelRef = useRef<HTMLSpanElement | null>(null);
  const [isScrolled, setIsScrolled] = useState(false);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const sentinel = sentinelRef.current;
    if (sentinel && typeof IntersectionObserver === 'function') {
      const observer = new IntersectionObserver(entries => {
        const entry = entries[entries.length - 1];
        if (entry) {
          setIsScrolled(!entry.isIntersecting);
        }
      });
      observer.observe(sentinel);
      return () => observer.disconnect();
    }

    const handleScroll = () =>
      setIsScrolled(window.scrollY > HEADER_DOCK_SCROLL_THRESHOLD_PX);
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });

    return () => window.removeEventListener('scroll', handleScroll);
  }, [enabled]);

  return { isScrolled, sentinelRef };
}

export interface HeaderNavCta {
  readonly href: string;
  readonly label: string;
}

export interface HeaderNavLinkItem {
  readonly href: string;
  readonly label: string;
  readonly treatment?: 'leading';
}

export type { HeaderFlyoutMenu };

// One front-door CTA for headers rendered without an explicit publicCta.
const DEFAULT_PUBLIC_CTA: HeaderNavCta =
  getHomepageFrontDoorCtaContract().primary;

type PublicAuthActionsProps = Readonly<{
  readonly minimal?: boolean;
  readonly minimalVariant?: 'link' | 'pill';
  readonly minimalLabel?: 'Sign in' | 'Log in';
  readonly publicCta?: HeaderNavCta;
}>;

function PublicAuthActions({
  minimal = false,
  minimalVariant = 'link',
  minimalLabel = 'Sign in',
  publicCta = DEFAULT_PUBLIC_CTA,
}: PublicAuthActionsProps = {}) {
  if (minimal) {
    if (minimalVariant === 'pill') {
      return (
        <HeaderPrimaryAuthLink
          href={APP_ROUTES.SIGNIN}
          // ui-casing-allow: minimal pill sign-in keeps sentence-case copy from current main
          label='Sign in'
          size='md'
          className='hidden sm:inline-flex'
        />
      );
    }

    return <MarketingSignInLink variant='ghost' label={minimalLabel} />;
  }
  return (
    <div className='flex items-center gap-2'>
      <Button
        asChild
        size='sm'
        variant='ghost'
        className='focus-ring-themed shrink-0 whitespace-nowrap'
      >
        <Link href={APP_ROUTES.SIGNIN} prefetch={false}>
          Log in
        </Link>
      </Button>
      <HeaderPrimaryAuthLink href={publicCta.href} label={publicCta.label} />
    </div>
  );
}

function HeaderPrimaryAuthLink({
  href,
  label,
  close,
  size = 'marketing',
  className,
}: Readonly<{
  href: string;
  label: string;
  close?: () => void;
  size?: 'md' | 'marketing' | 'marketing-header';
  className?: string;
}>) {
  return (
    <Button
      asChild
      size={size}
      variant='primary'
      className={cn('focus-ring-themed shrink-0 whitespace-nowrap', className)}
    >
      <Link
        href={href}
        onClick={close}
        prefetch={resolveMarketingAuthPrefetch(href)}
      >
        {label}
      </Link>
    </Button>
  );
}

function GlassAuthActions({
  publicCta = DEFAULT_PUBLIC_CTA,
  showContactLink = true,
  close,
  hidePublicCta = false,
}: Readonly<{
  close?: () => void;
  publicCta?: HeaderNavCta;
  showContactLink?: boolean;
  hidePublicCta?: boolean;
}>) {
  return (
    <div className='inline-flex min-h-8 items-center justify-center gap-2'>
      {showContactLink ? (
        <Link
          href={APP_ROUTES.SUPPORT}
          className='marketing-glass-header__text-link focus-ring-themed'
        >
          Contact
        </Link>
      ) : null}
      <Button
        asChild
        size='marketing-header'
        variant='ghost'
        className='marketing-login focus-ring-themed whitespace-nowrap'
      >
        <Link href={APP_ROUTES.SIGNIN} prefetch={false} onClick={close}>
          Log in
        </Link>
      </Button>
      {hidePublicCta ? null : (
        <HeaderPrimaryAuthLink
          href={publicCta.href}
          label={publicCta.label}
          size='marketing-header'
          close={close}
          className='marketing-glass-header__cta'
        />
      )}
    </div>
  );
}

function HeaderNavLink({
  current,
  className,
  href,
  label,
}: Readonly<{
  className: string;
  current?: boolean;
  href: string;
  label: string;
}>) {
  if (href.startsWith('/') && !href.startsWith('#')) {
    return (
      <Link
        href={href}
        className={className}
        aria-current={current ? 'page' : undefined}
      >
        {label}
      </Link>
    );
  }

  return (
    <a href={href} className={className}>
      {label}
    </a>
  );
}

/** Native popover + anchor flyout; class toggle fallback when unsupported. */
function MarketingGlassFlyout({
  menu,
  open,
  pathname,
}: Readonly<{
  menu: HeaderFlyoutMultiMenu;
  pathname?: string | null;
  open: boolean;
}>) {
  const { panelRef, nativePopover } = useMarketingNativePopover(open);
  const compact = menu.links.every(link => !link.description);

  return (
    <div
      ref={panelRef}
      id={`marketing-header-flyout-${menu.id}`}
      // Closed panels stay mounted but must not steal Tab into main.
      inert={!open ? true : undefined}
      aria-hidden={!open}
      {...(nativePopover ? { popover: 'manual' as const } : {})}
      style={
        {
          positionAnchor: `--marketing-flyout-${menu.id}`,
        } as CSSProperties
      }
      className={cn(
        'marketing-glass-header__flyout',
        compact && 'marketing-glass-header__flyout--compact',
        open && 'marketing-glass-header__flyout--open'
      )}
    >
      <div className='marketing-glass-header__flyout-inner'>
        <p className='marketing-glass-header__flyout-heading'>{menu.heading}</p>
        <div className='marketing-glass-header__flyout-grid'>
          {menu.links.map((link, index) => (
            <Link
              href={link.href}
              aria-current={pathname === link.href ? 'page' : undefined}
              key={`${menu.id}-${link.label}`}
              className='marketing-glass-header__flyout-link focus-ring-themed'
            >
              {compact ? null : (
                <span
                  className='marketing-glass-header__flyout-number'
                  aria-hidden='true'
                >
                  {(index + 1).toString().padStart(2, '0')}
                </span>
              )}
              <span className='min-w-0'>
                <span className='marketing-glass-header__flyout-label'>
                  {link.label}
                </span>
                {link.description ? (
                  <span className='marketing-glass-header__flyout-description'>
                    {link.description}
                  </span>
                ) : null}
              </span>
              {compact ? (
                <ArrowUpRight
                  aria-hidden='true'
                  className='marketing-glass-header__flyout-arrow'
                  size={16}
                  strokeWidth={1.8}
                />
              ) : null}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}

export function HeaderNav({
  sticky: _sticky = true,
  className,
  style,
  logoSize = 'sm',
  logoMarkSize,
  logoVariant = 'word',
  hideNav = false,
  hideDesktopNav = false,
  containerSize: _containerSize = 'lg',
  navLinks,
  mobileNavLinks,
  authMode = 'client',
  minimalAuth = false,
  minimalAuthVariant = 'link',
  minimalAuthLabel = 'Sign in',
  includePublicLoginInMobileNav = true,
  publicCta,
  hidePublicCta = false,
  presentation = 'default',
  flyoutMenus,
  marketingPathname,
  showContactLink = true,
  penContractId,
  logo,
}: HeaderNavProps = {}) {
  const headerRef = useRef<HTMLElement | null>(null);
  const closeFlyoutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const [openFlyoutId, setOpenFlyoutId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const isCanonicalMarketing = marketingPathname !== undefined;
  const isMarketingGlass = presentation === 'marketing-glass';
  const isHomepagePresentation = presentation === 'homepage-embedded';
  const isDocked = isMarketingGlass || isHomepagePresentation;
  const { isScrolled, sentinelRef } = useDockScrolled(isDocked);
  const resolvedFlyoutEntries = isMarketingGlass
    ? toHeaderNavEntries(flyoutMenus ?? [])
    : [];

  const clearFlyoutCloseTimer = useCallback(() => {
    if (closeFlyoutTimerRef.current === null) {
      return;
    }

    clearTimeout(closeFlyoutTimerRef.current);
    closeFlyoutTimerRef.current = null;
  }, []);

  const openFlyout = useCallback(
    (menuId: string) => {
      clearFlyoutCloseTimer();
      setOpenFlyoutId(menuId);
    },
    [clearFlyoutCloseTimer]
  );

  const closeFlyout = useCallback(
    (restoreFocus = false) => {
      clearFlyoutCloseTimer();

      if (restoreFocus && openFlyoutId !== null) {
        headerRef.current
          ?.querySelector<HTMLElement>(
            `[aria-controls="marketing-header-flyout-${openFlyoutId}"]`
          )
          ?.focus();
      }

      setOpenFlyoutId(null);
    },
    [clearFlyoutCloseTimer, openFlyoutId]
  );

  const scheduleFlyoutClose = useCallback(() => {
    clearFlyoutCloseTimer();
    closeFlyoutTimerRef.current = setTimeout(() => {
      setOpenFlyoutId(null);
      closeFlyoutTimerRef.current = null;
    }, 170);
  }, [clearFlyoutCloseTimer]);

  useEffect(() => {
    if (!isMarketingGlass || openFlyoutId === null) {
      return;
    }

    const closeIfOutside = (target: EventTarget | null) => {
      if (target instanceof Node && headerRef.current?.contains(target)) {
        return;
      }

      closeFlyout();
    };
    const handlePointerEnter = () => {
      clearFlyoutCloseTimer();
    };
    const handlePointerLeave = (event: PointerEvent) => {
      if (
        event.relatedTarget instanceof Node &&
        headerRef.current?.contains(event.relatedTarget)
      ) {
        return;
      }
      scheduleFlyoutClose();
    };
    const handleFocusIn = (event: FocusEvent) => {
      closeIfOutside(event.target);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeFlyout(true);
      }
    };

    const header = headerRef.current;
    const flyoutPanels = Array.from(
      header?.querySelectorAll<HTMLElement>(
        '.marketing-glass-header__flyout'
      ) ?? []
    );
    header?.addEventListener('pointerenter', handlePointerEnter);
    header?.addEventListener('pointerleave', handlePointerLeave);
    for (const panel of flyoutPanels) {
      panel.addEventListener('pointerenter', handlePointerEnter);
    }
    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      header?.removeEventListener('pointerenter', handlePointerEnter);
      header?.removeEventListener('pointerleave', handlePointerLeave);
      for (const panel of flyoutPanels) {
        panel.removeEventListener('pointerenter', handlePointerEnter);
      }
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    clearFlyoutCloseTimer,
    closeFlyout,
    isMarketingGlass,
    openFlyoutId,
    scheduleFlyoutClose,
  ]);

  useEffect(() => {
    return () => clearFlyoutCloseTimer();
  }, [clearFlyoutCloseTimer]);

  const navLinkClass = cn(
    'focus-ring-themed',
    getNavLinkVariantClass({ isHomepagePresentation, isMarketingGlass })
  );
  const navGroupClass = getNavGroupVariantClass({
    isHomepagePresentation,
    isMarketingGlass,
  });
  const hasDesktopNavLinks =
    !hideNav &&
    !hideDesktopNav &&
    (!!navLinks?.length || resolvedFlyoutEntries.length > 0);
  const mobileLinks = mobileNavLinks ?? navLinks;
  const hasMobileNavLinks =
    !hideNav && !hideDesktopNav && !!mobileLinks?.length;
  const leadingMarketingLinks = isMarketingGlass
    ? navLinks?.filter(link => link.treatment === 'leading')
    : undefined;
  const trailingNavLinks = isMarketingGlass
    ? navLinks?.filter(link => link.treatment !== 'leading')
    : navLinks;
  const renderNavLinks = (
    links: ReadonlyArray<HeaderNavLinkItem> | undefined
  ) =>
    links?.map(link => (
      <HeaderNavLink
        key={`${link.href}:${link.label}`}
        href={link.href}
        current={marketingPathname === link.href}
        label={link.label}
        className={navLinkClass}
      />
    ));
  const navLinksMarkup = hasDesktopNavLinks ? (
    <div className={cn('max-lg:hidden items-center lg:flex', navGroupClass)}>
      {renderNavLinks(leadingMarketingLinks)}
      {isMarketingGlass
        ? resolvedFlyoutEntries.map(entry => {
            if (entry.kind === 'link') return renderNavLinks([entry]);
            const { menu } = entry;
            const open = openFlyoutId === menu.id;

            return (
              <div key={menu.id} className='marketing-glass-header__nav-item'>
                <PlainButton
                  type='button'
                  className={cn(
                    navLinkClass,
                    (open ||
                      menu.links.some(
                        link => link.href === marketingPathname
                      )) &&
                      'marketing-glass-header__nav-link--active'
                  )}
                  style={
                    {
                      anchorName: `--marketing-flyout-${menu.id}`,
                    } as CSSProperties
                  }
                  aria-expanded={open}
                  aria-controls={`marketing-header-flyout-${menu.id}`}
                  onMouseEnter={() => openFlyout(menu.id)}
                  onPointerEnter={() => openFlyout(menu.id)}
                  onKeyDown={event => {
                    if (!shouldOpenFlyoutOnKey(event.key)) {
                      return;
                    }
                    event.preventDefault();
                    openFlyout(menu.id);
                  }}
                >
                  {menu.label}
                  <ChevronDown aria-hidden='true' size={13} strokeWidth={1.8} />
                </PlainButton>
                <MarketingGlassFlyout
                  menu={menu}
                  open={open}
                  pathname={marketingPathname}
                />
              </div>
            );
          })
        : null}
      {renderNavLinks(trailingNavLinks)}
    </div>
  ) : null;
  const containerClass =
    _containerSize === 'homepage'
      ? 'flex h-(--linear-header-height) w-full items-center gap-3 sm:gap-4 md:gap-6'
      : 'flex h-(--linear-header-height) w-full items-center gap-6';
  return (
    <>
      {isDocked ? (
        <span
          ref={sentinelRef}
          aria-hidden='true'
          className='header-nav__scroll-sentinel'
          data-testid='header-nav-scroll-sentinel'
        />
      ) : null}
      <ViewTransition name={SITE_HEADER_TRANSITION_NAME} default='none'>
        <header
          ref={headerRef}
          data-testid='header-nav'
          data-pen-contract={penContractId}
          data-presentation={presentation}
          data-scrolled={isScrolled ? 'true' : undefined}
          className={cn(
            'header-nav',
            isDocked && 'header-nav--docked',
            isMarketingGlass
              ? 'marketing-glass-header fixed top-0 left-0 right-0 w-full'
              : 'fixed top-0 left-0 right-0 w-full transition-colors duration-subtle motion-reduce:transition-none',
            presentation === 'homepage-embedded' || isMarketingGlass
              ? 'border-b border-transparent'
              : 'border-b',
            className
          )}
          style={{
            fontSynthesisWeight: 'none',
            borderColor:
              presentation === 'homepage-embedded' || isMarketingGlass
                ? 'transparent'
                : 'var(--linear-border-default)',
            backgroundColor:
              presentation === 'homepage-embedded' || isMarketingGlass
                ? 'transparent'
                : 'var(--linear-bg-header)',
            zIndex: 100,
            backdropFilter:
              presentation === 'homepage-embedded' || isMarketingGlass
                ? 'none'
                : `blur(var(--blur-header))`,
            WebkitBackdropFilter:
              presentation === 'homepage-embedded' || isMarketingGlass
                ? 'none'
                : `blur(var(--blur-header))`,
            minWidth: 0,
            minHeight: 0,
            /* iOS safe area: push header content below the notch/Dynamic Island */
            paddingTop: 'env(safe-area-inset-top)',
            ...style,
          }}
        >
          <nav
            className={cn(
              !isMarketingGlass && 'mx-auto w-full px-5 sm:px-6',
              getNavContainerVariantClass({
                containerSize: _containerSize,
                isMarketingGlass,
              })
            )}
            role={mobileMenuOpen ? 'none' : undefined}
            aria-label={mobileMenuOpen ? undefined : 'Primary Navigation'}
          >
            <div className={containerClass}>
              <div className='flex items-center'>
                {logo ?? (
                  <LogoLink
                    logoSize={logoSize}
                    logoMarkSize={logoMarkSize}
                    variant={logoVariant}
                    className={cn(
                      'rounded-md',
                      isMarketingGlass &&
                        hasMobileNavLinks &&
                        'max-[380px]:hidden'
                    )}
                  />
                )}
                {isMarketingGlass && hasMobileNavLinks && !logo && (
                  <LogoLink
                    variant='icon'
                    logoSize='sm'
                    className='min-[380px]:hidden rounded-md'
                    data-testid='compact-logo'
                  />
                )}
              </div>

              {isHomepagePresentation ? navLinksMarkup : null}

              {/* Spacer pushes nav + auth to the right */}
              <div
                className={cn('flex-1', isMarketingGlass && 'max-lg:hidden')}
                aria-hidden='true'
              />

              {/* Nav links - desktop only, right-aligned */}
              {isHomepagePresentation ? null : navLinksMarkup}

              {/* Divider between nav and auth - desktop only */}
              {hasDesktopNavLinks &&
              presentation !== 'homepage-embedded' &&
              !isMarketingGlass ? (
                <div
                  className='mx-1.5 max-md:hidden h-4 w-px bg-(--linear-border-subtle)'
                  aria-hidden='true'
                />
              ) : null}

              {/* Auth actions */}
              <div
                className={cn(
                  isMarketingGlass &&
                    hasMobileNavLinks &&
                    authMode !== 'public-static'
                    ? 'hidden items-center gap-1 lg:flex'
                    : 'flex items-center gap-1',
                  isMarketingGlass && 'max-lg:ml-auto',
                  isHomepagePresentation && 'homepage-header-auth'
                )}
              >
                {authMode === 'public-static' && isMarketingGlass ? (
                  <GlassAuthActions
                    hidePublicCta={hidePublicCta}
                    publicCta={publicCta}
                    showContactLink={showContactLink}
                  />
                ) : authMode === 'public-static' ? (
                  <PublicAuthActions
                    minimal={minimalAuth}
                    minimalVariant={minimalAuthVariant}
                    minimalLabel={minimalAuthLabel}
                    publicCta={publicCta}
                  />
                ) : (
                  <AuthActions />
                )}
              </div>

              {/* Mobile hamburger menu - shown on small screens only */}
              {hasMobileNavLinks && (
                <div className='flex lg:hidden items-center'>
                  <MobileNav
                    onOpenChange={
                      isCanonicalMarketing ? setMobileMenuOpen : undefined
                    }
                    navLinks={mobileLinks}
                    groups={isCanonicalMarketing ? flyoutMenus : undefined}
                    publicActions={
                      isMarketingGlass &&
                      authMode === 'public-static' &&
                      includePublicLoginInMobileNav
                        ? close => (
                            <GlassAuthActions
                              close={close}
                              publicCta={publicCta}
                              hidePublicCta={hidePublicCta}
                              showContactLink={false}
                            />
                          )
                        : undefined
                    }
                    includePublicLogin={includePublicLoginInMobileNav}
                    publicCtaHref={publicCta?.href}
                    publicCtaLabel={publicCta?.label}
                    authenticatedUserSlot={
                      <LazyUserButton
                        showUserInfo
                        settingsHref={APP_ROUTES.SETTINGS}
                      />
                    }
                  />
                </div>
              )}
            </div>
          </nav>
        </header>
      </ViewTransition>
    </>
  );
}

'use client';

import { PlainButton } from '@jovie/ui';
import { ArrowRight, Menu, X } from 'lucide-react';
import Link from 'next/link';
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatedIconSwap } from '@/components/atoms/AnimatedIconSwap';
import { APP_ROUTES, PUBLIC_ENTRY_HREF } from '@/constants/routes';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { useAuthSafe } from '@/hooks/useClerkSafe';
import { useIsAuthenticated } from '@/hooks/useIsAuthenticated';
import { FOCUSABLE_SELECTOR } from '@/lib/a11y/modal-focus-boundary';
import { usePublicPathname } from '@/lib/navigation/use-public-pathname';
import { cn } from '@/lib/utils';

type NavLink = { readonly href: string; readonly label: string };
type NavGroup = {
  readonly id: string;
  readonly label: string;
  readonly links: readonly NavLink[];
};

// ── Hoisted style objects (avoid re-creating on every render → less GC pressure) ──

const CTA_BUTTON_STYLE: CSSProperties = {
  color: 'var(--linear-btn-primary-fg)',
  backgroundColor: 'var(--linear-btn-primary-bg)',
  border: '1px solid var(--linear-btn-primary-border)',
  boxShadow: 'var(--shadow-button)',
};

const OVERLAY_STYLE: CSSProperties = {
  background: 'var(--mobile-nav-scrim)',
  backdropFilter: 'blur(8px)',
  WebkitBackdropFilter: 'blur(8px)',
};

const NAV_PANEL_STYLE: CSSProperties = {
  backgroundColor:
    'color-mix(in oklab, var(--linear-bg-surface-0) 95%, white 5%)',
  borderTop:
    '1px solid color-mix(in oklab, var(--linear-border-subtle) 85%, white 15%)',
  boxShadow: 'var(--shadow-mobile-nav-sheet)',
  paddingBottom: 'calc(24px + env(safe-area-inset-bottom))',
  maxHeight: 'calc(100dvh - env(safe-area-inset-top))',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
};

const GRABBER_STYLE: CSSProperties = {
  background:
    'color-mix(in oklab, var(--linear-text-tertiary) 40%, transparent)',
};

function buildNavLinks(
  customNavLinks: ReadonlyArray<NavLink> | undefined,
  showAuthenticatedAction: boolean,
  includePublicLogin: boolean
): NavLink[] {
  let baseLinks: NavLink[];
  if (customNavLinks) {
    baseLinks = [...customNavLinks];
  } else {
    baseLinks = [];
  }

  if (!showAuthenticatedAction && includePublicLogin) {
    // ui-casing-allow: canonical sentence-case auth label; MobileNav.test asserts 'Log In' must not appear
    baseLinks.push({ href: APP_ROUTES.SIGNIN, label: 'Log in' });
  }

  return baseLinks;
}

/** The toggle, then the panel's controls: the open menu's whole tab cycle. */
export function menuFocusStops(
  toggle: HTMLElement | null,
  panel: HTMLElement | null
): HTMLElement[] {
  const inPanel = panel
    ? Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
    : [];
  return [...(toggle ? [toggle] : []), ...inPanel];
}

/**
 * Where Tab goes inside the open menu: the next stop in the cycle, wrapping
 * at either end, and back in from anywhere else. The toggle sits in the
 * header and the panel at the end of the body, so the browser's own order
 * would leave the menu.
 */
export function nextMenuStop(
  stops: readonly HTMLElement[],
  active: Element | null,
  backwards: boolean
): HTMLElement | null {
  if (stops.length === 0) return null;
  const index = stops.indexOf(active as HTMLElement);
  if (index === -1) return backwards ? stops[stops.length - 1] : stops[0];
  const step = backwards ? -1 : 1;
  return stops[(index + step + stops.length) % stops.length];
}

function MobileNavCta({
  showAuthenticatedAction,
  close,
  publicCtaHref = PUBLIC_ENTRY_HREF,
  publicCtaLabel = 'Sign up',
}: Readonly<{
  showAuthenticatedAction: boolean;
  close: () => void;
  publicCtaHref?: string;
  publicCtaLabel?: string;
}>) {
  const href = showAuthenticatedAction ? APP_ROUTES.DASHBOARD : publicCtaHref;
  const label = showAuthenticatedAction ? 'Open App' : publicCtaLabel;

  return (
    <Link
      href={href}
      className={cn(
        'group flex items-center justify-center gap-2 h-13 rounded-xl',
        'text-base font-semibold',
        'transition-colors duration-subtle ease-subtle'
      )}
      style={CTA_BUTTON_STYLE}
      onClick={close}
    >
      {label}
      <ArrowRight size={16} className='transition-colors duration-subtle' />
    </Link>
  );
}

export function MobileNav({
  navLinks: customNavLinks,
  groups,
  publicActions,
  includePublicLogin = true,
  publicCtaHref,
  publicCtaLabel,
  authenticatedUserSlot,
  onOpenChange,
}: {
  readonly navLinks?: readonly NavLink[];
  readonly groups?: readonly NavGroup[];
  readonly publicActions?: (close: () => void) => ReactNode;
  readonly includePublicLogin?: boolean;
  readonly publicCtaHref?: string;
  readonly publicCtaLabel?: string;
  readonly authenticatedUserSlot?: ReactNode;
  readonly onOpenChange?: (isOpen: boolean) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const pathname = usePublicPathname();
  const isAuthed = useIsAuthenticated();
  const { isSignedIn: clerkSignedIn } = useAuthSafe();
  const showAuthenticatedAction = !!(isAuthed && clerkSignedIn);

  const isDesktop = useBreakpoint('lg');
  const changeOpen = useCallback(
    (open: boolean) => {
      setIsOpen(open);
      onOpenChange?.(open);
    },
    [onOpenChange]
  );
  const close = useCallback(() => changeOpen(false), [changeOpen]);
  // Scrim dismissal returns focus to the toggle, as Escape does.
  const closeAndReturnFocus = useCallback(() => {
    close();
    toggleRef.current?.focus();
  }, [close]);

  // Close menu on route changes
  useEffect(() => {
    close();
  }, [pathname, close]);

  // Return navigation to the desktop header when the mobile trigger hides.
  useEffect(() => {
    if (onOpenChange && isDesktop) close();
  }, [close, isDesktop, onOpenChange]);

  // Prevent body scroll when menu is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.removeProperty('overflow');
    }
    return () => {
      document.body.style.removeProperty('overflow');
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) panelRef.current?.querySelector('a')?.focus();
  }, [isOpen]);

  // Escape closes; Tab stays on what the open menu shows (its links and the
  // close toggle), never the page under the scrim.
  useEffect(() => {
    if (!isOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        close();
        toggleRef.current?.focus();
        return;
      }
      if (e.key === 'Tab') {
        const stops = menuFocusStops(toggleRef.current, panelRef.current);
        const next = nextMenuStop(stops, document.activeElement, e.shiftKey);
        if (next) {
          e.preventDefault();
          next.focus();
        }
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, close]);

  const navLinks = buildNavLinks(
    customNavLinks,
    showAuthenticatedAction,
    includePublicLogin && !publicActions
  );

  function renderLink(link: NavLink, index: number) {
    return (
      <Link
        key={`${link.href}-${link.label}`}
        href={link.href}
        aria-current={pathname === link.href ? 'page' : undefined}
        className={cn(
          'flex items-center h-13 px-4 rounded-xl focus-ring-themed',
          'text-base font-medium text-primary-token',
          'transition-colors duration-subtle ease-subtle motion-reduce:transition-none',
          'hover:bg-(--linear-bg-hover)',
          pathname === link.href && 'bg-(--linear-bg-hover)',
          'animate-[mobile-nav-item-in_400ms_ease-out_both] motion-reduce:animate-none'
        )}
        style={{ animationDelay: `${80 + index * 50}ms` }}
        onClick={close}
      >
        {link.label}
      </Link>
    );
  }

  // Portal target for overlay + nav panel (avoids backdrop-filter containing block)
  const portalTarget = typeof document === 'undefined' ? null : document.body;

  return (
    <>
      {/* Toggle button */}
      <PlainButton
        ref={toggleRef}
        type='button'
        onClick={() => changeOpen(!isOpen)}
        className={cn(
          'relative z-[101] inline-flex items-center justify-center size-11',
          'rounded-lg border-0 bg-transparent cursor-pointer',
          'text-primary-token',
          'transition-colors duration-subtle ease-subtle',
          '[-webkit-tap-highlight-color:transparent]',
          'hover:bg-(--linear-bg-hover)',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--linear-accent)'
        )}
        aria-label={isOpen ? 'Close menu' : 'Open menu'}
        aria-expanded={isOpen}
        aria-controls='mobile-nav-panel'
      >
        {/* Hamburger → X morphing via the shared icon-swap primitive */}
        <AnimatedIconSwap
          activeKey={isOpen ? 'close' : 'open'}
          className='size-5'
        >
          {isOpen ? <X size={20} /> : <Menu size={20} />}
        </AnimatedIconSwap>
      </PlainButton>

      {/* Portal: render overlay + nav panel outside header to avoid
          backdrop-filter creating a containing block that clips fixed positioning */}
      {isOpen &&
        portalTarget &&
        createPortal(
          <>
            {/* Full-screen overlay */}
            <div
              className={cn(
                'fixed inset-0 z-[99]',
                'transition-opacity duration-cinematic ease-cinematic',
                'opacity-100 pointer-events-auto'
              )}
              onClick={closeAndReturnFocus}
              aria-hidden='true'
              style={OVERLAY_STYLE}
            />

            {/* Navigation panel */}
            <div
              ref={panelRef}
              id='mobile-nav-panel'
              role='dialog'
              aria-modal='true'
              className={cn(
                'fixed inset-x-0 bottom-0 z-[100]',
                'rounded-t-3xl',
                'transition-[opacity,transform] duration-cinematic ease-cinematic',
                'translate-y-0 opacity-100 pointer-events-auto'
              )}
              style={NAV_PANEL_STYLE}
              aria-label='Mobile Navigation'
            >
              {/* Grabber handle */}
              <div className='flex justify-center pt-3 pb-2' aria-hidden='true'>
                <div className='w-9 h-1 rounded-full' style={GRABBER_STYLE} />
              </div>

              {/* Nav links */}
              <nav
                aria-label='Mobile Navigation Links'
                className='flex flex-col gap-1 px-4 pt-1'
              >
                {groups?.map(group => {
                  const [first, second] = group.links;
                  if (!first) return null;
                  if (!second) {
                    return renderLink(
                      { href: first.href, label: group.label },
                      0
                    );
                  }
                  return (
                    <section key={group.id} aria-label={group.label}>
                      <p className='px-4 pt-2 text-sm text-secondary-token'>
                        {group.label}
                      </p>
                      {group.links.map(renderLink)}
                    </section>
                  );
                })}
                {navLinks.map(renderLink)}

                {/* Primary CTA */}
                <div
                  className='pt-2 animate-[mobile-nav-item-in_400ms_ease-out_both] motion-reduce:animate-none'
                  style={{
                    animationDelay: `${80 + navLinks.length * 50}ms`,
                  }}
                >
                  {publicActions && !showAuthenticatedAction ? (
                    <div className='flex justify-center py-1.5'>
                      {publicActions(close)}
                    </div>
                  ) : (
                    <MobileNavCta
                      showAuthenticatedAction={showAuthenticatedAction}
                      close={close}
                      publicCtaHref={publicCtaHref}
                      publicCtaLabel={publicCtaLabel}
                    />
                  )}
                </div>
              </nav>

              {/* User section (authenticated) */}
              {showAuthenticatedAction && authenticatedUserSlot ? (
                <div
                  className={cn(
                    'mx-4 mt-4 pt-4',
                    'border-t border-subtle',
                    'animate-[mobile-nav-item-in_400ms_ease-out_both]'
                  )}
                  style={{
                    animationDelay: `${80 + (navLinks.length + 1) * 50}ms`,
                  }}
                >
                  {authenticatedUserSlot}
                </div>
              ) : null}
            </div>
          </>,
          portalTarget
        )}
    </>
  );
}

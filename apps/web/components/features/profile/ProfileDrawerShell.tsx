'use client';

// @coverage-via apps/web/tests/components/profile/ProfileDrawerShell.interaction.test.tsx

import { PlainButton, Popover, PopoverAnchor, PopoverContent } from '@jovie/ui';
import { ChevronLeft, X } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Drawer } from 'vaul';
import type { ProfileSurfacePresentation } from '@/features/profile/contracts';
import {
  isLiveOpener,
  useModalFocusBoundary,
} from '@/lib/a11y/modal-focus-boundary';
import {
  isProfileMenuOpener,
  resolveProfileMenuOpener,
} from '@/lib/a11y/profile-menu-opener';
import { PROFILE_Z } from '@/lib/profile/z-index-constants';
import { cn } from '@/lib/utils';
import './ProfileDrawerShell.surface.css';

/**
 * root: the menu (title + close). secondary: a view reached from another
 * sheet (back + title + close). direct: a task sheet opened on its own
 * (title + close, no back, since there is nowhere to go back to).
 */
type ProfileDrawerNavigationLevel = 'root' | 'secondary' | 'direct';

interface ProfileDrawerShellProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly subtitle?: string;
  readonly onBack?: () => void;
  readonly navigationLevel?: ProfileDrawerNavigationLevel;
  readonly children: React.ReactNode;
  /** @deprecated Prefer uniform styling. Only use for edge cases. */
  readonly contentClassName?: string;
  /** @deprecated Prefer uniform styling. Only use for edge cases. */
  readonly bodyClassName?: string;
  readonly dataTestId?: string;
  readonly presentation?: ProfileSurfacePresentation;
  /**
   * Float the sheet above the bottom safe area with all corners rounded, so
   * a short task sheet ends on its own edge instead of the screen's.
   */
  readonly floating?: boolean;
  /**
   * Desktop / pointer-fine presentation: render a compact popover anchored to
   * this element instead of a bottom sheet. Mobile callers omit it and keep the
   * sheet. Resolved lazily (`current` is read when the popover opens).
   */
  readonly anchorRef?: React.RefObject<HTMLElement | null>;
}

export function ProfileDrawerShell({
  open,
  onOpenChange,
  title,
  subtitle,
  onBack,
  navigationLevel = 'root',
  children,
  contentClassName, // NOSONAR -- deprecated prop kept for backward compat; used internally to apply caller overrides
  bodyClassName, // NOSONAR -- deprecated prop kept for backward compat; used internally to apply caller overrides
  dataTestId,
  presentation = 'standalone',
  floating = false,
  anchorRef,
}: ProfileDrawerShellProps) {
  const titleId = useId();
  const [modalNode, attachModalRef] = useState<HTMLElement | null>(null);
  // Vaul attaches its portal after the opening effect. Node identity must
  // activate the same boundary that synchronous embedded dialogs already use.
  const modalRef = useMemo(() => ({ current: modalNode }), [modalNode]);
  const openerRef = useRef<HTMLElement | null>(null);
  // Radix hands focus back on close from a timer. Read the live open state
  // there, so a close that settles after a fast reopen cannot pull focus out
  // of the reopened surface.
  const openRef = useRef(open);
  const wasOpenForOpenerRef = useRef(false);
  useLayoutEffect(() => {
    openRef.current = open;
    if (!open) {
      wasOpenForOpenerRef.current = false;
      return;
    }

    const wasOpen = wasOpenForOpenerRef.current;
    wasOpenForOpenerRef.current = true;

    const active =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const stored = openerRef.current;
    // Capture the opener only when the surface opens; presentation swaps while
    // open often leave activeElement on body after the previous dialog unmounts.
    if (!wasOpen) {
      if (isProfileMenuOpener(active)) {
        openerRef.current = active;
        return;
      }
      if (isLiveOpener(active)) {
        openerRef.current = active;
      }
      return;
    }

    if (stored && !stored.isConnected && isProfileMenuOpener(stored)) {
      const live = resolveProfileMenuOpener(stored);
      if (live) openerRef.current = live;
    }
  }, [open, presentation]);
  const restoreOpenerFocus = useCallback(() => {
    const stored = openerRef.current;
    if (!stored) return;
    const opener = isProfileMenuOpener(stored)
      ? (resolveProfileMenuOpener(stored) ?? stored)
      : stored;
    if (isLiveOpener(opener) && !opener.closest('[inert]')) {
      openerRef.current = opener;
      opener.focus({ preventScroll: true });
    }
  }, []);
  // Keep the original opener across presentation changes. A Vaul portal
  // restores after its exit animation; embedded dialogs unmount immediately.
  useEffect(() => {
    if (!open && !modalNode?.isConnected) restoreOpenerFocus();
  }, [modalNode, open, restoreOpenerFocus]);
  const handleCloseAutoFocus = useCallback(
    (event: Event) => {
      event.preventDefault();
      if (!openRef.current) restoreOpenerFocus();
    },
    [restoreOpenerFocus]
  );
  const restoreAnchorFocus = useCallback(() => {
    if (openRef.current) return;
    const anchor = anchorRef?.current;
    if (anchor?.isConnected) anchor.focus({ preventScroll: true });
  }, [anchorRef]);
  const accessibleDescriptionId = useId();
  const accessibleDescription = subtitle ?? 'Profile menu and actions.';
  const isSecondaryHeader = navigationLevel === 'secondary' && Boolean(onBack);
  const handleDismiss = useCallback(() => onOpenChange(false), [onOpenChange]);
  useModalFocusBoundary(modalRef, open, {
    restoreFocus: true,
    onDismiss: handleDismiss,
    lockScroll: presentation === 'embedded' || presentation === 'modal',
    instanceKey: presentation,
    returnFocusRef: openerRef,
  });
  const floatingCard = floating || presentation === 'embedded';
  const drawerHeightStyle = {
    ['--profile-drawer-height-max' as string]: 'min(472px, 62dvh)',
    ['--profile-drawer-header' as string]: '76px',
  } as React.CSSProperties;
  const contentClasses = cn(
    'profile-drawer-shell-surface relative flex max-h-(--profile-drawer-height-max) w-full flex-col overflow-hidden rounded-t-(--profile-drawer-radius-mobile) bg-[color:var(--profile-drawer-bg)] text-primary-token md:max-w-(--profile-shell-max-width) md:rounded-t-(--profile-drawer-radius-desktop)',
    floatingCard && 'profile-drawer-floating',
    contentClassName
  );
  const [bodyNode, setBodyNode] = useState<HTMLDivElement | null>(null);
  // Animate between measured natural heights, then let flexbox take over again.
  useLayoutEffect(() => {
    const body = bodyNode;
    if (
      !open ||
      !body ||
      typeof ResizeObserver === 'undefined' ||
      globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    )
      return;
    let previous = body.offsetHeight;
    let animation: Animation | undefined;
    const observer = new ResizeObserver(() => {
      const next = body.offsetHeight;
      if (next === previous || animation?.playState === 'running') return;
      animation = body.animate?.(
        [{ height: previous + 'px' }, { height: next + 'px' }],
        { duration: 200, easing: 'ease-out' }
      );
      previous = next;
    });
    observer.observe(body);
    return () => {
      observer.disconnect();
      animation?.cancel();
    };
  }, [open, bodyNode]);

  const control =
    'flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-primary-token focus-visible:ring-2 focus-visible:ring-focus';
  // 44px targets surround the 40px visible circles.
  const header = (
    <div
      className='relative z-10 shrink-0 px-5 pt-6 pb-3'
      data-testid={`profile-drawer-${navigationLevel}-header`}
    >
      {!anchorRef && (
        <div
          aria-hidden='true'
          className='profile-drawer-shell-handle absolute top-2 left-1/2 h-1 w-9 -translate-x-1/2 rounded-full'
        />
      )}
      <div className='flex h-10 items-center justify-center px-12'>
        {isSecondaryHeader ? (
          <PlainButton
            onClick={onBack}
            className={cn(control, 'absolute left-5 top-6 -m-0.5')}
            aria-label='Back'
            data-testid='profile-drawer-back-button'
          >
            <span className='profile-drawer-control'>
              <ChevronLeft className='size-5' aria-hidden='true' />
            </span>
          </PlainButton>
        ) : null}
        <div
          className='flex w-full min-w-0 flex-col justify-center'
          data-testid='profile-drawer-title-slot'
        >
          <h2
            id={titleId}
            className='profile-drawer-heading truncate text-center font-semibold leading-tight text-primary-token'
          >
            {title}
          </h2>
        </div>
        <PlainButton
          onClick={handleDismiss}
          className={cn(control, 'absolute right-5 top-6 -m-0.5')}
          aria-label='Close'
          data-testid='profile-drawer-close-button'
        >
          <span className='profile-drawer-control'>
            <X className='size-5' aria-hidden='true' />
          </span>
        </PlainButton>
      </div>
    </div>
  );

  const body = (
    <div
      ref={setBodyNode}
      data-testid='profile-drawer-body'
      className={cn(
        'relative z-10 min-h-0 overflow-y-auto overscroll-contain touch-pan-y px-5',
        floatingCard
          ? 'profile-drawer-floating-body'
          : 'profile-drawer-docked-body',
        bodyClassName
      )}
    >
      {children}
    </div>
  );

  if (anchorRef) {
    return (
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverAnchor virtualRef={anchorRef as React.RefObject<HTMLElement>} />
        <PopoverContent
          align='end'
          side='bottom'
          sideOffset={8}
          testId={dataTestId}
          aria-labelledby={titleId}
          aria-describedby={accessibleDescriptionId}
          className='w-80 max-w-80'
          onCloseAutoFocus={event => {
            event.preventDefault();
            restoreAnchorFocus();
          }}
          onInteractOutside={event => {
            // The trigger toggles the popover itself; closing here first would
            // make its click reopen it.
            const target = event.target;
            if (target instanceof Node && anchorRef.current?.contains(target)) {
              event.preventDefault();
            }
          }}
        >
          <span id={accessibleDescriptionId} className='sr-only'>
            {accessibleDescription}
          </span>
          <div
            style={drawerHeightStyle}
            className='profile-drawer-popover -m-1 flex max-h-(--profile-drawer-height-max) flex-col overflow-hidden'
          >
            {header}
            {body}
          </div>
        </PopoverContent>
      </Popover>
    );
  }

  if (presentation === 'embedded') {
    if (!open) {
      return null;
    }

    return (
      <>
        <PlainButton
          aria-label='Close Drawer Overlay'
          data-modal-backdrop
          tabIndex={-1}
          className={cn(
            'profile-drawer-shell-scrim-light fixed inset-0',
            PROFILE_Z.LOCAL_CONTENT
          )}
          onClick={handleDismiss}
        />
        {/* Tablet and embedded widths: a detached card floating above the
            bottom edge, capped at 384px, not an edge-to-edge sheet
            (Tim, jov.ie/tim at 768-1179px: the menu filled ~90% of the
            frame). Match the modal path: role=dialog on a positioned div
            (not a native <dialog>) so ds-owner stays on @jovie/ui. The lane
            is the sheet's declared container; the dialog spans it exactly. */}
        <div
          data-sheet-container
          className={`absolute inset-x-3 bottom-3 ${PROFILE_Z.STICKY_CHROME} mx-auto max-w-96`}
        >
          <div
            ref={attachModalRef}
            className='relative m-0 w-full border-0 bg-transparent p-0'
            data-testid={dataTestId}
            role='dialog'
            aria-modal='true'
            aria-describedby={accessibleDescriptionId}
            aria-labelledby={titleId}
            style={drawerHeightStyle}
            tabIndex={-1}
          >
            <div
              className={cn(
                'profile-drawer-shell-surface-card relative flex max-h-(--profile-drawer-height-max) w-full flex-col overflow-hidden rounded-(--profile-drawer-radius-desktop) border bg-[color:var(--profile-drawer-bg)] text-primary-token',
                floatingCard && 'profile-drawer-floating',
                contentClassName
              )}
            >
              <span id={accessibleDescriptionId} className='sr-only'>
                {accessibleDescription}
              </span>
              {header}
              {body}
            </div>
          </div>
        </div>
      </>
    );
  }

  if (presentation === 'modal') {
    if (!open) {
      return null;
    }

    return (
      <div
        className={cn(
          'profile-drawer-shell-scrim-light absolute inset-0 flex items-center justify-center p-6',
          PROFILE_Z.EMBEDDED_MODAL
        )}
      >
        <PlainButton
          aria-label='Close Modal Overlay'
          data-modal-backdrop
          tabIndex={-1}
          className='absolute inset-0'
          onClick={handleDismiss}
        />
        <div
          ref={attachModalRef}
          className='profile-drawer-shell-surface-card relative z-10 flex max-h-[min(760px,calc(100%-24px))] w-full max-w-108 flex-col overflow-hidden rounded-(--profile-card-radius) border bg-[color:var(--profile-drawer-bg)] text-primary-token'
          data-testid={dataTestId}
          role='dialog'
          aria-modal='true'
          aria-describedby={accessibleDescriptionId}
          aria-labelledby={titleId}
          tabIndex={-1}
          style={{
            ['--profile-drawer-height-max' as string]:
              'min(760px, calc(100dvh - 48px))',
            ['--profile-drawer-header' as string]: '76px',
          }}
        >
          <span id={accessibleDescriptionId} className='sr-only'>
            {accessibleDescription}
          </span>
          {header}
          {body}
        </div>
      </div>
    );
  }

  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange}>
      <Drawer.Portal>
        <Drawer.Overlay
          className={cn(
            'profile-drawer-shell-scrim-heavy fixed inset-0 backdrop-blur-sm',
            PROFILE_Z.MODAL_DRAWER_BACKDROP
          )}
          onClick={handleDismiss}
          data-modal-backdrop
          tabIndex={-1}
          data-testid='profile-drawer-overlay'
        />
        <div
          className={`fixed inset-x-0 bottom-0 ${PROFILE_Z.MODAL_DRAWER_CONTENT} flex justify-center`}
        >
          <Drawer.Content
            ref={attachModalRef}
            onCloseAutoFocus={handleCloseAutoFocus}
            className={contentClasses}
            style={drawerHeightStyle}
            data-testid={dataTestId}
            aria-modal='true'
            aria-labelledby={titleId}
          >
            <Drawer.Title asChild>
              <span className='sr-only'>{title}</span>
            </Drawer.Title>
            <Drawer.Description asChild>
              <span className='sr-only'>{accessibleDescription}</span>
            </Drawer.Description>
            {header}
            {body}
          </Drawer.Content>
        </div>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

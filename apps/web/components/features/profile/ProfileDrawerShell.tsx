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
import { useModalFocusBoundary } from '@/lib/a11y/modal-focus-boundary';
import { PROFILE_Z } from '@/lib/profile/z-index-constants';
import { cn } from '@/lib/utils';
import './ProfileDrawerShell.surface.css';

/**
 * root: the menu (handle + title). secondary: a view reached from another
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
  /** Center short task titles between the existing equal 44px controls. */
  readonly centerTitle?: boolean;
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
  /**
   * A still render of the open embedded sheet (marketing devices): the scrim
   * only dims (no dismiss target), with no focus boundary and no page scroll
   * lock, because the host page stays live around it. Only meaningful with `presentation='embedded'`.
   */
  readonly still?: boolean;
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
  centerTitle = false,
  floating = false,
  anchorRef,
  still = false,
}: ProfileDrawerShellProps) {
  const titleId = useId();
  const [modalNode, attachModalRef] = useState<HTMLElement | null>(null);
  // Vaul attaches its portal after the opening effect. Node identity must
  // activate the same boundary that synchronous embedded dialogs already use.
  const modalRef = useMemo(() => ({ current: modalNode }), [modalNode]);
  const openerRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (open) {
      openerRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    }
  }, [open]);
  const restoreOpenerFocus = useCallback(() => {
    const opener = openerRef.current;
    if (opener?.isConnected && !opener.closest('[inert]')) {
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
      if (!open) restoreOpenerFocus();
    },
    [open, restoreOpenerFocus]
  );
  const restoreAnchorFocus = useCallback(() => {
    const anchor = anchorRef?.current;
    if (anchor?.isConnected) anchor.focus({ preventScroll: true });
  }, [anchorRef]);
  const subtitleId = useId();
  const accessibleDescriptionId = useId();
  const accessibleDescription = subtitle ?? 'Profile menu and actions.';
  const isSecondaryHeader = navigationLevel === 'secondary' && Boolean(onBack);
  const isDirectHeader = navigationLevel === 'direct';
  const handleDismiss = useCallback(() => onOpenChange(false), [onOpenChange]);
  useModalFocusBoundary(modalRef, open && !still, {
    restoreFocus: true,
    onDismiss: handleDismiss,
    lockScroll: presentation === 'embedded' || presentation === 'modal',
    instanceKey: presentation,
  });
  // The drawer uses one capped envelope across releases, pay, tour, and
  // subscribe so desktop preview shells never jump when swapping views.
  // `--profile-drawer-height-max` is intentionally shorter than the full phone
  // height to match the reference mock's exposed hero area.
  // Tablet/embedded cards always float: they size to their content and clear
  // the bottom tab bar (Tim, jov.ie/tim at 1000px: the menu card ran the full
  // envelope height and slid under the tabs).
  const floatingCard = floating || presentation === 'embedded';
  const drawerHeightStyle = {
    ['--profile-drawer-height-max' as string]: 'min(472px, 62dvh)',
    ['--profile-drawer-header' as string]: '72px',
  } as React.CSSProperties;
  const contentClasses = cn(
    'profile-drawer-shell-surface relative flex max-h-(--profile-drawer-height-max) w-full flex-col overflow-hidden rounded-t-(--profile-drawer-radius-mobile) border-t bg-[color:var(--profile-drawer-bg)] text-primary-token md:max-w-(--profile-shell-max-width) md:rounded-t-(--profile-drawer-radius-desktop)',
    floatingCard && 'profile-drawer-floating',
    contentClassName
  );
  // Fixed height (not min-h) so overflow-y-auto activates on overflow; min-h
  // lets the body grow past the parent's max-h and get clipped by overflow-hidden.
  // Docked sheets keep one fixed body height so switching views never jumps.
  // A floating task sheet sizes to its content (capped at the same height),
  // so a short list ends on the sheet's edge instead of empty space.
  const bodyHeightClass = floatingCard
    ? 'profile-drawer-floating-body'
    : 'h-[calc(var(--profile-drawer-height-max)_-_var(--profile-drawer-header))]';
  const bodyClasses = `relative z-10 ${bodyHeightClass} overflow-y-auto overscroll-contain [touch-action:pan-y] [will-change:scroll-position] px-5 ${floatingCard ? '' : 'pb-[calc(1.25rem_+_env(safe-area-inset-bottom))]'} pt-3 ${bodyClassName ?? ''}`;

  const header = (
    <>
      <div className='profile-drawer-shell-hairline pointer-events-none absolute inset-x-0 top-0 h-px' />

      <div className='relative z-10 shrink-0 px-5 pb-2.5 pt-3'>
        <div className='absolute inset-x-0 top-3 flex justify-center'>
          <div className='profile-drawer-shell-handle h-1 w-10 rounded-full' />
        </div>

        {isSecondaryHeader ? (
          <div className='grid grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-2.5 pt-5'>
            <PlainButton
              onClick={onBack}
              className='flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[color:var(--color-bg-hover)] text-tertiary-token transition-colors duration-subtle ease-subtle hover:bg-interactive-active hover:text-secondary-token focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus'
              aria-label='Back'
              data-testid='profile-drawer-back-button'
            >
              <ChevronLeft className='h-4 w-4' aria-hidden='true' />
            </PlainButton>

            <div
              className='flex min-h-[2.625rem] min-w-0 flex-col justify-center py-px'
              data-testid='profile-drawer-title-slot'
            >
              <h2
                id={titleId}
                className={cn(
                  'truncate text-mid font-semibold leading-[1.08] tracking-[-0.018em] text-primary-token',
                  centerTitle && 'text-center'
                )}
              >
                {title}
              </h2>
              <div className='mt-0.5 min-h-[0.9rem]'>
                {subtitle ? (
                  <p
                    id={subtitleId}
                    className={cn(
                      'truncate text-3xs font-[440] leading-[1.1] tracking-tight text-tertiary-token',
                      centerTitle && 'text-center'
                    )}
                  >
                    {subtitle}
                  </p>
                ) : (
                  <span
                    aria-hidden='true'
                    className='block h-[0.9rem] w-full'
                    data-testid='profile-drawer-subtitle-placeholder'
                  />
                )}
              </div>
            </div>

            <PlainButton
              onClick={handleDismiss}
              className='flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[color:var(--color-bg-hover)] text-tertiary-token transition-colors duration-subtle ease-subtle hover:bg-interactive-active hover:text-secondary-token focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus'
              aria-label='Close'
              data-testid='profile-drawer-close-button'
            >
              <X className='h-4 w-4' aria-hidden='true' />
            </PlainButton>
          </div>
        ) : isDirectHeader ? (
          <div
            className='flex items-center gap-3 pt-5'
            data-testid='profile-drawer-direct-header'
          >
            <div
              className='flex min-h-[2.625rem] min-w-0 flex-1 flex-col justify-center py-px'
              data-testid='profile-drawer-title-slot'
            >
              <h2
                id={titleId}
                className='truncate text-mid font-semibold leading-[1.08] tracking-[-0.018em] text-primary-token'
              >
                {title}
              </h2>
              {subtitle ? (
                <p
                  id={subtitleId}
                  className='mt-0.5 truncate text-3xs font-[440] leading-[1.1] tracking-tight text-tertiary-token'
                >
                  {subtitle}
                </p>
              ) : null}
            </div>
            <PlainButton
              onClick={handleDismiss}
              className='flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[color:var(--color-bg-hover)] text-tertiary-token transition-colors duration-subtle ease-subtle hover:bg-interactive-active hover:text-secondary-token focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus'
              aria-label='Close'
              data-testid='profile-drawer-close-button'
            >
              <X className='h-4 w-4' aria-hidden='true' />
            </PlainButton>
          </div>
        ) : (
          <div className='pt-5' data-testid='profile-drawer-root-header'>
            <div
              className='min-h-8 min-w-0'
              data-testid='profile-drawer-title-slot'
            >
              <h2
                id={titleId}
                className='truncate text-mid font-semibold leading-[1.08] tracking-[-0.018em] text-primary-token'
              >
                {title}
              </h2>
              {subtitle ? (
                <p
                  id={subtitleId}
                  className='mt-1 truncate text-3xs font-[440] leading-[1.1] tracking-tight text-tertiary-token'
                >
                  {subtitle}
                </p>
              ) : null}
            </div>
          </div>
        )}
      </div>

      {isSecondaryHeader || isDirectHeader ? (
        <div className='mx-5 h-px bg-[color:var(--color-border-subtle)]' />
      ) : null}
    </>
  );

  const body = <div className={bodyClasses}>{children}</div>;

  if (anchorRef) {
    const showHeader = isSecondaryHeader || isDirectHeader;
    return (
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverAnchor virtualRef={anchorRef as React.RefObject<HTMLElement>} />
        <PopoverContent
          align='end'
          side='bottom'
          sideOffset={8}
          testId={dataTestId}
          aria-labelledby={titleId}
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
          <h2 id={titleId} className='sr-only'>
            {title}
          </h2>
          {showHeader ? (
            <div
              className='flex items-center gap-1 px-1 pb-1.5 pt-0.5'
              data-testid='profile-popover-header'
            >
              {isSecondaryHeader ? (
                <PlainButton
                  onClick={onBack}
                  className='flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-tertiary-token transition-colors duration-subtle hover:bg-interactive-hover hover:text-secondary-token focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus'
                  aria-label='Back'
                  data-testid='profile-drawer-back-button'
                >
                  <ChevronLeft className='h-4 w-4' aria-hidden='true' />
                </PlainButton>
              ) : null}
              <p
                aria-hidden='true'
                className={cn(
                  'truncate text-sm font-semibold tracking-tight text-primary-token',
                  !isSecondaryHeader && 'pl-2.5'
                )}
              >
                {title}
              </p>
            </div>
          ) : null}
          <div
            className='max-h-96 overflow-y-auto overscroll-contain px-0.5'
            data-testid='profile-popover-body'
          >
            {children}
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
        {still ? (
          <div
            aria-hidden='true'
            className={cn(
              'profile-drawer-shell-scrim-light pointer-events-none absolute inset-0',
              PROFILE_Z.LOCAL_CONTENT
            )}
          />
        ) : (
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
        )}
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
            aria-modal={still ? undefined : 'true'}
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

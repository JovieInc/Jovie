import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { cloneElement, isValidElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ProfileDrawerShell } from '@/features/profile/ProfileDrawerShell';

vi.mock('vaul', () => ({
  Drawer: {
    Root: ({
      children,
    }: {
      readonly children: ReactNode;
      readonly open: boolean;
      readonly onOpenChange: (open: boolean) => void;
    }) => <>{children}</>,
    Portal: ({ children }: { readonly children: ReactNode }) => <>{children}</>,
    Overlay: (props: Record<string, unknown>) => <div {...props} />,
    Content: ({
      children,
      ...props
    }: {
      readonly children: ReactNode;
      [key: string]: unknown;
    }) => (
      <div role='dialog' aria-modal='true' {...props}>
        {children}
      </div>
    ),
    Title: ({
      children,
      asChild,
      ...props
    }: {
      readonly children: ReactNode;
      readonly asChild?: boolean;
      [key: string]: unknown;
    }) =>
      asChild && isValidElement(children) ? (
        cloneElement(children, props)
      ) : (
        <h2 {...props}>{children}</h2>
      ),
    Description: ({
      children,
      asChild,
      ...props
    }: {
      readonly children: ReactNode;
      readonly asChild?: boolean;
      [key: string]: unknown;
    }) =>
      asChild && isValidElement(children) ? (
        cloneElement(children, props)
      ) : (
        <p {...props}>{children}</p>
      ),
  },
}));

describe('ProfileDrawerShell', () => {
  it.each([false, true])(
    'respects reduced motion (%s) on content resize',
    reduced => {
      let notify = () => {};
      const disconnect = vi.fn();
      vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(callback: () => void) {
            notify = callback;
          }
          observe() {}
          disconnect = disconnect;
        }
      );
      try {
        const { unmount } = render(
          <ProfileDrawerShell open onOpenChange={vi.fn()} title='Menu'>
            <div>Menu content</div>
          </ProfileDrawerShell>
        );
        const body = screen.getByTestId('profile-drawer-body');
        const cancel = vi.fn();
        body.animate = vi.fn().mockReturnValue({ cancel });
        Object.defineProperty(body, 'offsetHeight', { value: 132 });
        notify();
        if (reduced) expect(body.animate).not.toHaveBeenCalled();
        else
          expect(body.animate).toHaveBeenCalledWith(
            [{ height: '0px' }, { height: '132px' }],
            expect.objectContaining({ duration: 200 })
          );
        unmount();
        if (!reduced) {
          expect(cancel).toHaveBeenCalled();
          expect(disconnect).toHaveBeenCalled();
        }
      } finally {
        vi.unstubAllGlobals();
      }
    }
  );

  it('exposes a labeled dialog contract with optional description', () => {
    render(
      <ProfileDrawerShell
        open
        onOpenChange={vi.fn()}
        title='Tour Dates'
        subtitle='Upcoming shows and ticket links.'
      >
        <div>Drawer body</div>
      </ProfileDrawerShell>
    );

    const dialog = screen.getByRole('dialog');

    expect(dialog).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Tour Dates' })).toBeVisible();
    expect(screen.getByText('Upcoming shows and ticket links.')).toHaveClass(
      'sr-only'
    );
    expect(screen.getByText('Drawer body')).toBeInTheDocument();
  });

  it('renders a close button for secondary navigation headers', () => {
    const onOpenChange = vi.fn();

    render(
      <ProfileDrawerShell
        open
        onOpenChange={onOpenChange}
        title='Menu'
        onBack={vi.fn()}
        navigationLevel='secondary'
      >
        <div>Drawer body</div>
      </ProfileDrawerShell>
    );

    const close = screen.getByTestId('profile-drawer-close-button');
    expect(close).toBeVisible();
    expect(close).toHaveAttribute('aria-label', 'Close');

    fireEvent.click(close);

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  // Regression: tap targets on mode drawers must meet WCAG 2.5.5 (44×44 min).
  // Found by /qa on 2026-04-23 against every mode drawer on mobile viewport.
  it('sizes the secondary-header tap targets to at least 44×44', () => {
    render(
      <ProfileDrawerShell
        open
        onOpenChange={vi.fn()}
        title='Menu'
        onBack={vi.fn()}
        navigationLevel='secondary'
      >
        <div>Drawer body</div>
      </ProfileDrawerShell>
    );

    const close = screen.getByTestId('profile-drawer-close-button');
    const back = screen.getByTestId('profile-drawer-back-button');
    // Tailwind: h-11 w-11 → 2.75rem → 44px.
    expect(close.className).toMatch(/\bh-11\b/);
    expect(close.className).toMatch(/\bw-11\b/);
    expect(back.className).toMatch(/\bh-11\b/);
    expect(back.className).toMatch(/\bw-11\b/);
  });

  it('optically centers a terminal title between equal header controls', () => {
    render(
      <ProfileDrawerShell
        open
        onOpenChange={vi.fn()}
        title='Pay'
        onBack={vi.fn()}
        navigationLevel='secondary'
      >
        <div>Drawer body</div>
      </ProfileDrawerShell>
    );

    expect(screen.getByRole('heading', { name: 'Pay' })).toHaveClass(
      'text-center'
    );
  });

  it('keeps Close at the root without a Back placeholder', () => {
    render(
      <ProfileDrawerShell open onOpenChange={vi.fn()} title='Menu'>
        <div>Drawer body</div>
      </ProfileDrawerShell>
    );

    expect(screen.queryByTestId('profile-drawer-back-placeholder')).toBeNull();
    expect(screen.getByTestId('profile-drawer-close-button')).toBeVisible();
    expect(screen.getByTestId('profile-drawer-root-header')).toBeVisible();
    expect(screen.getByTestId('profile-drawer-title-slot')).toBeInTheDocument();
    expect(
      screen.queryByTestId('profile-drawer-subtitle-placeholder')
    ).toBeNull();
  });

  it.each(['root', 'secondary', 'direct'] as const)(
    'shares a centered, content-sized %s sheet with Close',
    navigationLevel => {
      render(
        <ProfileDrawerShell
          open
          title='Menu'
          subtitle='Artist actions'
          navigationLevel={navigationLevel}
          onBack={vi.fn()}
          onOpenChange={vi.fn()}
        >
          <div>Body</div>
        </ProfileDrawerShell>
      );
      expect(screen.getByRole('heading', { name: 'Menu' })).toHaveClass(
        'text-center'
      );
      expect(screen.getByRole('button', { name: 'Close' })).toBeVisible();
      expect(Boolean(screen.queryByRole('button', { name: 'Back' }))).toBe(
        navigationLevel === 'secondary'
      );
      expect(screen.getByText('Artist actions')).toHaveClass('sr-only');
      const body = screen.getByTestId('profile-drawer-body');
      expect(body).toHaveClass('min-h-0', 'overflow-y-auto');
      expect(body.className).not.toMatch(/(?:^|\s)h-/);
      expect(body.style.height).toBe('');
    }
  );

  it('renders the back button only for secondary navigation levels', () => {
    const onBack = vi.fn();

    render(
      <ProfileDrawerShell
        open
        onOpenChange={vi.fn()}
        onBack={onBack}
        navigationLevel='secondary'
        title='Contact'
      >
        <div>Drawer body</div>
      </ProfileDrawerShell>
    );

    expect(screen.getByTestId('profile-drawer-back-button')).toBeVisible();
    expect(screen.queryByTestId('profile-drawer-back-placeholder')).toBeNull();
    expect(screen.getByTestId('profile-drawer-title-slot')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('profile-drawer-back-button'));

    expect(onBack).toHaveBeenCalledTimes(1);
  });

  // JOV-1993: flex children must shrink so tall content scrolls within the cap.
  it('lets short content fit and tall content scroll inside the capped sheet', () => {
    render(
      <ProfileDrawerShell
        open
        onOpenChange={vi.fn()}
        title='About'
        dataTestId='scroll-drawer'
      >
        <div data-testid='drawer-body-content'>Body</div>
      </ProfileDrawerShell>
    );

    const body = screen.getByTestId('drawer-body-content').parentElement;
    expect(body).not.toBeNull();
    expect(body?.className).toMatch(/\boverflow-y-auto\b/);
    expect(body).toHaveClass('min-h-0');
    expect(body?.className).not.toMatch(/(?:^|\s)h-/);
    expect(screen.getByTestId('scroll-drawer').className).toContain(
      'max-h-(--profile-drawer-height-max)'
    );
    expect(body?.className).not.toMatch(
      /\bmin-h-\[calc\(var\(--profile-drawer-height-max\)/
    );
  });

  // Regression: tapping the overlay must dismiss the standalone (vaul) drawer.
  // Mobile Safari does not reliably trigger Radix's onPointerDownOutside on
  // single-finger taps, so the shell adds an explicit onClick on Drawer.Overlay.
  it('closes the standalone drawer when the backdrop is tapped', () => {
    const onOpenChange = vi.fn();

    render(
      <ProfileDrawerShell open onOpenChange={onOpenChange} title='Menu'>
        <div>Drawer body</div>
      </ProfileDrawerShell>
    );

    fireEvent.click(screen.getByTestId('profile-drawer-overlay'));

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('floats embedded drawers as a capped card above the shell edge', () => {
    const onOpenChange = vi.fn();
    render(
      <ProfileDrawerShell
        open
        onOpenChange={onOpenChange}
        title='Contact'
        presentation='embedded'
        dataTestId='embedded-drawer'
      >
        <div>Drawer body</div>
      </ProfileDrawerShell>
    );

    // Embedded is the 768-1179px presentation. An edge-to-edge sheet there
    // filled ~90% of the frame (Tim, jov.ie/tim); it is a detached card
    // capped at popover width instead.
    const lane = screen.getByTestId('embedded-drawer').parentElement;
    expect(lane).toHaveAttribute('data-sheet-container');
    expect(lane?.className).toContain('inset-x-3 bottom-3');
    expect(lane?.className).toContain('max-w-96');
    expect(screen.getByTestId('embedded-drawer')).toHaveClass('w-full');
    const backdrop = screen.getByRole('button', {
      name: 'Close Drawer Overlay',
    });
    expect(backdrop).not.toHaveAttribute('inert');
    expect(backdrop).not.toHaveAttribute('aria-hidden');
    fireEvent.click(backdrop);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('keeps the modal backdrop interactive while isolating background content', () => {
    const onOpenChange = vi.fn();
    render(
      <ProfileDrawerShell
        open
        onOpenChange={onOpenChange}
        title='Pay'
        presentation='modal'
        dataTestId='modal-drawer'
      >
        <div>Drawer body</div>
      </ProfileDrawerShell>
    );

    expect(screen.getByTestId('modal-drawer')).toHaveAttribute(
      'aria-modal',
      'true'
    );
    const backdrop = screen.getByRole('button', {
      name: 'Close Modal Overlay',
    });
    expect(backdrop).not.toHaveAttribute('inert');
    expect(backdrop).not.toHaveAttribute('aria-hidden');
    fireEvent.click(backdrop);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

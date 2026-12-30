import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import * as modalFocusBoundary from '@/lib/a11y/modal-focus-boundary';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ProfileDrawerShell } from './ProfileDrawerShell';

describe('ProfileDrawerShell', () => {
  it.each([
    { presentation: 'modal' as const, label: 'modal' },
    { presentation: 'embedded' as const, label: 'embedded' },
  ])(
    'has no axe violations in $label presentation',
    async ({ presentation }) => {
      const { container } = render(
        <ProfileDrawerShell
          open
          onOpenChange={vi.fn()}
          title='Menu'
          presentation={presentation}
          dataTestId='profile-drawer'
        >
          <p>Share Profile</p>
        </ProfileDrawerShell>
      );
      expect(screen.getByTestId('profile-drawer')).toBeInTheDocument();
      await expectNoA11yViolations(container);
    }
  );

  // JOV-18016: 10px subtitles fail the 11px product-shot text minimum.
  it.each([
    { header: 'root', props: {} },
    { header: 'direct', props: { navigationLevel: 'direct' as const } },
    { header: 'secondary', props: { navigationLevel: 'secondary' as const } },
  ])(
    'keeps the $header subtitle as a screen reader description',
    ({ props }) => {
      render(
        <ProfileDrawerShell
          open
          onOpenChange={vi.fn()}
          title='Share Profile'
          subtitle='Copy the link or post it anywhere.'
          {...props}
        >
          <p>Copy Link</p>
        </ProfileDrawerShell>
      );
      expect(
        screen.getByText('Copy the link or post it anywhere.')
      ).toHaveClass('sr-only');
    }
  );

  it('places the embedded card in a declared sheet lane it spans', () => {
    render(
      <ProfileDrawerShell
        open
        onOpenChange={vi.fn()}
        title='Menu'
        presentation='embedded'
        dataTestId='profile-drawer'
      >
        <p>Share Profile</p>
      </ProfileDrawerShell>
    );
    const card = screen.getByTestId('profile-drawer');
    expect(card.parentElement).toHaveAttribute('data-sheet-container');
    expect(card).toHaveClass('w-full');
  });

  it('sizes the embedded menu card to its content above the tab bar', () => {
    render(
      <ProfileDrawerShell
        open
        onOpenChange={vi.fn()}
        title='Menu'
        presentation='embedded'
        dataTestId='profile-drawer'
      >
        <p>Share Profile</p>
      </ProfileDrawerShell>
    );
    const surface = screen.getByTestId('profile-drawer').firstElementChild;
    // profile-drawer-floating clears --profile-bottom-nav-height; the body
    // class sizes to content instead of the fixed docked-sheet height.
    expect(surface).toHaveClass('profile-drawer-floating');
    expect(
      screen.getByText('Share Profile').closest('.profile-drawer-floating-body')
    ).not.toBeNull();
  });

  it('has no axe violations with a long truncated title', async () => {
    const title =
      'A very long drawer title that should truncate cleanly across the header';
    const { container } = render(
      <ProfileDrawerShell
        open
        onOpenChange={vi.fn()}
        title={title}
        presentation='modal'
        navigationLevel='direct'
      >
        <p>Body</p>
      </ProfileDrawerShell>
    );
    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('has no axe violations in an RTL overflow frame', async () => {
    const title = 'قائمة الملف الشخصي';
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <ProfileDrawerShell
          open
          onOpenChange={vi.fn()}
          title={title}
          presentation='modal'
          navigationLevel='direct'
        >
          <p>المحتوى</p>
        </ProfileDrawerShell>
      </div>
    );
    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('uses PlainButton for the close control', () => {
    render(
      <ProfileDrawerShell
        open
        onOpenChange={vi.fn()}
        title='Pay'
        presentation='modal'
        navigationLevel='direct'
      >
        <p>Body</p>
      </ProfileDrawerShell>
    );
    const close = screen.getByTestId('profile-drawer-close-button');
    expect(close.getAttribute('data-slot')).toBe('plain-button');
    expect(close).toHaveClass('h-11', 'w-11');
  });

  it('dismisses via the close control', async () => {
    const onOpenChange = vi.fn();
    render(
      <ProfileDrawerShell
        open
        onOpenChange={onOpenChange}
        title='Pay'
        presentation='modal'
        navigationLevel='direct'
      >
        <p>Body</p>
      </ProfileDrawerShell>
    );
    await userEvent.click(screen.getByTestId('profile-drawer-close-button'));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('restores Menu focus after an embedded-to-modal presentation swap while open', async () => {
    const user = userEvent.setup();
    const menu = document.createElement('button');
    menu.setAttribute('aria-label', 'Menu');
    menu.setAttribute('aria-haspopup', 'dialog');
    menu.textContent = 'Menu';
    document.body.appendChild(menu);

    function Harness({ presentation }: { presentation: 'embedded' | 'modal' }) {
      const [open, setOpen] = useState(true);
      return (
        <ProfileDrawerShell
          open={open}
          onOpenChange={setOpen}
          title='Menu'
          presentation={presentation}
        >
          <p>Share</p>
        </ProfileDrawerShell>
      );
    }

    menu.focus();
    const { rerender } = render(<Harness presentation='embedded' />);
    rerender(<Harness presentation='modal' />);
    await user.keyboard('{Escape}');
    expect(menu).toHaveFocus();

    menu.remove();
  });

  it('restores Share focus after an embedded-to-modal presentation swap while open', async () => {
    const user = userEvent.setup();
    const share = document.createElement('button');
    share.setAttribute('aria-haspopup', 'dialog');
    share.textContent = 'Share release';
    document.body.appendChild(share);

    const menu = document.createElement('button');
    menu.setAttribute('aria-label', 'Menu');
    menu.setAttribute('aria-haspopup', 'dialog');
    document.body.appendChild(menu);

    function Harness({ presentation }: { presentation: 'embedded' | 'modal' }) {
      const [open, setOpen] = useState(true);
      return (
        <ProfileDrawerShell
          open={open}
          onOpenChange={setOpen}
          title='Share'
          presentation={presentation}
        >
          <p>Copy link</p>
        </ProfileDrawerShell>
      );
    }

    share.focus();
    const { rerender } = render(<Harness presentation='embedded' />);
    rerender(<Harness presentation='modal' />);
    await user.keyboard('{Escape}');
    expect(share).toHaveFocus();

    share.remove();
    menu.remove();
  });

  it('restores focus to a non-menu opener when a page Menu also exists', async () => {
    const user = userEvent.setup();
    const share = document.createElement('button');
    share.setAttribute('aria-haspopup', 'dialog');
    share.textContent = 'Share release';
    document.body.appendChild(share);

    const menu = document.createElement('button');
    menu.setAttribute('aria-label', 'Menu');
    menu.setAttribute('aria-haspopup', 'dialog');
    document.body.appendChild(menu);

    function Harness() {
      const [open, setOpen] = useState(true);
      return (
        <ProfileDrawerShell
          open={open}
          onOpenChange={setOpen}
          title='Share'
          presentation='embedded'
        >
          <p>Copy link</p>
        </ProfileDrawerShell>
      );
    }

    share.focus();
    render(<Harness />);
    await user.keyboard('{Escape}');
    expect(share).toHaveFocus();

    share.remove();
    menu.remove();
  });

  it('passes the opener ref to the modal focus boundary for restore', () => {
    const boundary = vi.spyOn(modalFocusBoundary, 'useModalFocusBoundary');
    const menu = document.createElement('button');
    menu.setAttribute('aria-label', 'Menu');
    menu.setAttribute('aria-haspopup', 'dialog');
    document.body.appendChild(menu);
    menu.focus();
    render(
      <ProfileDrawerShell
        open
        onOpenChange={vi.fn()}
        title='Menu'
        presentation='embedded'
      >
        <p>Share</p>
      </ProfileDrawerShell>
    );
    const [, isOpen, options] = boundary.mock.calls.at(0) ?? [];
    expect(isOpen).toBe(true);
    expect(options).toMatchObject({
      instanceKey: 'embedded',
      restoreFocus: true,
      lockScroll: true,
      returnFocusRef: expect.objectContaining({ current: menu }),
    });
    boundary.mockRestore();
    menu.remove();
  });

  it('renders the embedded surface as a role=dialog card (not a native dialog)', () => {
    const { container } = render(
      <ProfileDrawerShell
        open
        onOpenChange={vi.fn()}
        title='Menu'
        presentation='embedded'
        dataTestId='embedded-drawer'
      >
        <p>Share</p>
      </ProfileDrawerShell>
    );
    expect(screen.getByTestId('embedded-drawer')).toHaveAttribute(
      'role',
      'dialog'
    );
    expect(container.querySelector('dialog')).toBeNull();
  });

  it('keeps focus in a fast reopen when the last close hands focus back late', () => {
    vi.useFakeTimers();
    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    const shell = (open: boolean) => (
      <ProfileDrawerShell
        open={open}
        onOpenChange={vi.fn()}
        title='Menu'
        anchorRef={{ current: trigger }}
      >
        <button type='button'>Share</button>
      </ProfileDrawerShell>
    );
    try {
      const view = render(shell(true));
      expect(document.querySelector('.profile-drawer-shell-handle')).toBeNull();
      expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();

      view.rerender(shell(false));
      view.rerender(shell(true));
      expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();

      act(() => {
        vi.runAllTimers();
      });
      expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
    } finally {
      vi.useRealTimers();
      trigger.remove();
    }
  });
});

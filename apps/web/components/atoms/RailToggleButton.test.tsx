import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

vi.mock('@jovie/ui', async importOriginal => ({
  ...(await importOriginal<typeof import('@jovie/ui')>()),
  TooltipShortcut: ({
    children,
    side,
  }: {
    readonly children: React.ReactNode;
    readonly side: string;
  }) => <span data-tooltip-side={side}>{children}</span>,
}));

import { RailToggleButton } from './RailToggleButton';

// JOV-17016: rail toggles use label-only TooltipShortcut wrappers.
describe('RailToggleButton', () => {
  it('keeps manual disclosure keyboard reachable through explicit pinning', async () => {
    const onToggle = vi.fn();
    const user = userEvent.setup();
    const props = {
      side: 'right' as const,
      previewTrigger: false,
      controlsId: 'profile-rail',
      openLabel: 'Hide profile',
      closedLabel: 'Show profile',
      onToggle,
    };
    // Fixture only: the app always renders the rail that aria-controls names.
    const { container, rerender } = render(
      <>
        <RailToggleButton {...props} open={false} indicator />
        <aside id='profile-rail' aria-label='Profile' />
      </>
    );
    expect(container.querySelector('[data-update-available]')).toHaveAttribute(
      'aria-hidden',
      'true'
    );
    const button = screen.getByRole('button', { name: 'Show profile' });
    expect(button).toHaveAttribute('data-rail-preview-trigger', 'false');
    expect(button).toHaveAttribute('aria-controls', 'profile-rail');
    await expectNoA11yViolations(container);
    await user.tab();
    await user.hover(button);
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(onToggle).not.toHaveBeenCalled();
    await user.keyboard(' ');
    expect(onToggle).toHaveBeenCalledOnce();
    rerender(
      <>
        <RailToggleButton {...props} open pinned />
        <aside id='profile-rail' aria-label='Profile' />
      </>
    );
    expect(button).toHaveFocus();
    expect(button).toHaveAccessibleName('Hide profile');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button).toHaveAttribute('aria-pressed', 'true');
    await expectNoA11yViolations(container);
    await user.click(button);
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('data-pointer-focus');
    expect(button).toHaveClass(
      'data-pointer-focus:focus-visible:ring-0',
      'data-pointer-focus:focus-visible:ring-offset-0'
    );
    await user.keyboard('{Enter}');
    expect(button).toHaveFocus();
    expect(button).not.toHaveAttribute('data-pointer-focus');
    expect(button).toHaveClass('focus-visible:ring-2');
    await user.click(button);
    expect(button).toHaveAttribute('data-pointer-focus');
    await user.click(screen.getByRole('complementary', { name: 'Profile' }));
    expect(button).not.toHaveFocus();
    expect(button).not.toHaveAttribute('data-pointer-focus');
  });

  it('uses one static chrome contract for a left rail', async () => {
    const onToggle = vi.fn();
    const user = userEvent.setup();

    render(
      <RailToggleButton
        side='left'
        open
        openLabel='Collapse sidebar'
        closedLabel='Expand sidebar'
        onToggle={onToggle}
        dataTestId='left-toggle'
        iconTestId='left-icon'
      />
    );

    const button = screen.getByTestId('left-toggle');
    expect(button).toHaveAttribute('data-rail-toggle', 'left');
    expect(button.parentElement).toHaveAttribute('data-tooltip-side', 'right');
    expect(button).toHaveClass(
      'h-7',
      'w-7',
      'rounded-full',
      'before:h-11',
      'before:w-11'
    );
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(button.className).not.toContain('aria-pressed:bg-');
    expect(button).toHaveClass('bg-transparent');
    expect(button).not.toHaveClass(
      'focus-visible:bg-interactive-hover',
      'focus-visible:bg-surface-1'
    );
    expect(button.className).not.toContain('active:scale');
    expect(screen.getByTestId('left-icon')).toHaveAttribute(
      'aria-hidden',
      'true'
    );

    await user.click(button);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('exposes preview visibility separately from saved pin state', () => {
    render(
      <RailToggleButton
        side='right'
        open
        pinned={false}
        controlsId='profile-rail'
        openLabel='Pin profile'
        closedLabel='Show profile'
        onToggle={vi.fn()}
      />
    );
    const button = screen.getByRole('button', { name: 'Pin profile' });
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(button).toHaveAttribute('aria-controls', 'profile-rail');
  });

  it('mirrors the same contract for a closed right rail', () => {
    render(
      <RailToggleButton
        side='right'
        open={false}
        openLabel='Hide profile'
        closedLabel='Show profile'
        onToggle={vi.fn()}
        dataTestId='right-toggle'
      />
    );

    const button = screen.getByTestId('right-toggle');
    expect(button).toHaveAttribute('data-rail-toggle', 'right');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(button).toHaveAttribute('aria-label', 'Show profile');
    expect(button).toHaveClass(
      'h-7',
      'w-7',
      'rounded-full',
      'before:h-11',
      'before:w-11'
    );
  });

  it.each([
    ['left', true, 'lucide-rail-left-open'],
    ['left', false, 'lucide-rail-left-closed'],
    ['right', true, 'lucide-rail-right-open'],
    ['right', false, 'lucide-rail-right-closed'],
  ] as const)(
    'draws the %s rail (open=%s) from the Jovie rail family',
    (side, open, glyph) => {
      render(
        <RailToggleButton
          side={side}
          open={open}
          openLabel='Hide'
          closedLabel='Show'
          onToggle={vi.fn()}
          dataTestId='toggle'
          iconTestId='toggle-icon'
        />
      );

      const icon = screen.getByTestId('toggle-icon');
      expect(icon.getAttribute('class')).toContain(glyph);
      expect(icon.getAttribute('class')).not.toMatch(/lucide-(panel|chevron)-/);
    }
  );

  it('lets a rail control override the mirrored rail art', () => {
    render(
      <RailToggleButton
        side='left'
        open
        openLabel='Pin sidebar'
        closedLabel='Expand sidebar'
        onToggle={vi.fn()}
        iconOverride='Pin'
        iconTestId='toggle-icon'
      />
    );
    expect(screen.getByTestId('toggle-icon').getAttribute('class')).toContain(
      'lucide-pin'
    );
  });

  it('keeps the 14px rail glyph by default and accepts a caller glyph size', () => {
    const props = {
      side: 'left' as const,
      open: true,
      openLabel: 'Collapse sidebar',
      closedLabel: 'Expand sidebar',
      onToggle: vi.fn(),
    };
    const { unmount } = render(
      <RailToggleButton {...props} iconTestId='default-icon' />
    );
    expect(screen.getByTestId('default-icon')).toHaveClass('size-3.5');
    unmount();
    render(
      <RailToggleButton
        {...props}
        iconTestId='sized-icon'
        iconClassName='size-(--app-shell-sidebar-icon-size)'
      />
    );
    expect(screen.getByTestId('sized-icon')).toHaveClass(
      'size-(--app-shell-sidebar-icon-size)'
    );
    expect(screen.getByTestId('sized-icon')).not.toHaveClass('size-3.5');
  });
});

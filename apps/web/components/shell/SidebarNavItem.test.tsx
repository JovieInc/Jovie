import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  getSidebarNavIconClassName,
  getSidebarNavRowClassName,
  SidebarNavItem,
} from './SidebarNavItem';

describe('SidebarNavItem active chrome', () => {
  it('uses primary-token text and a Jovie teal icon without a left rail or decoration', () => {
    const row = getSidebarNavRowClassName({ active: true });
    const icon = getSidebarNavIconClassName({ active: true });

    expect(row).toContain('text-primary-token');
    expect(row).toContain(
      'group-data-[sidebar-contextual-rail=true]:grid-cols-1'
    );
    expect(row).not.toContain('collapsible=icon');
    // The active row carries the only soft glow in the dimmed rail.
    expect(row).toContain('shadow-(--sidebar-active-glow)');
    expect(row).not.toContain('inset_2px_0');
    expect(row).not.toContain('before:');
    expect(row).not.toContain('after:');
    expect(icon).toContain('text-accent-teal!');
  });

  it('keeps an enabled New Chat primary action off muted or disabled chrome', () => {
    const row = getSidebarNavRowClassName({ tone: 'primary' });
    const icon = getSidebarNavIconClassName({ tone: 'primary' });

    expect(row).toContain('bg-sidebar-accent/40');
    expect(row).toContain('text-sidebar-item-foreground');
    expect(row).not.toContain('opacity-50');
    expect(row).not.toContain('pointer-events-none');
    expect(row).not.toContain('text-sidebar-muted');
    expect(icon).toContain('text-accent-teal!');
    expect(icon).not.toContain('text-sidebar-muted/70');
  });

  it('applies the calm expanded rail geometry without changing collapsed rows', () => {
    // Founder lock 2026-09-25 (Linear-scale density): calm rows are 28px and
    // the active state is borderless — same neutral-tint chrome as resting
    // rows, no visible border reappears on selection.
    const row = getSidebarNavRowClassName({ calm: true, active: true });
    const icon = getSidebarNavIconClassName({ calm: true });
    const collapsedRow = getSidebarNavRowClassName({
      calm: true,
      collapsed: true,
    });

    expect(row).toContain('h-(--app-shell-sidebar-row-height)');
    expect(row).toContain('rounded-lg');
    expect(row).toContain('grid-cols-(--app-shell-sidebar-nav-grid)');
    expect(row).not.toContain('border-subtle');
    expect(icon).toContain('size-(--app-shell-sidebar-icon-size)');
    expect(collapsedRow).toContain('h-(--app-shell-sidebar-row-height)');
  });

  it('keeps long labels inside the grid and preserves keyboard focus chrome', () => {
    const longLabel =
      'A deliberately long navigation destination that must fade instead of overflowing';
    const TestIcon = (props: { className?: string }) => <svg {...props} />;

    render(
      <SidebarNavItem
        item={{ icon: TestIcon, label: longLabel }}
        collapsed={false}
      />
    );

    const row = screen.getByRole('button', { name: longLabel });
    const label = screen.getByText(longLabel);
    row.focus();
    fireEvent.focus(row);

    expect(row).toHaveFocus();
    expect(row.className).toContain('focus-visible:ring-2');
    expect(label.className).toContain('overflow-hidden');
    expect(label.className).toContain('text-clip');
    expect(label.className).toContain('justify-self-stretch');
    expect(label.className).not.toContain('justify-self-start');
    // JOV-6181: even long labels no longer fade on these rows — truncation
    // stays handled by overflow clipping alone.
    expect(label.className).not.toContain('mask-image');
  });

  // JOV-6181 regression: these rows have no trailing overlay, so the old
  // unconditional terminal mask-image fade sheared the trailing glyph on the
  // compact w-fit New Chat primary pill ("Chat" rendered as "Cha").
  it('never applies a terminal fade to the New Chat primary pill label', () => {
    const TestIcon = (props: { className?: string }) => <svg {...props} />;

    render(
      <SidebarNavItem
        item={{ icon: TestIcon, label: 'New Chat' }}
        collapsed={false}
      />
    );

    const label = screen.getByText('New Chat');
    expect(label.className).not.toContain('mask-image');
    expect(label.className).toContain('overflow-hidden');
    expect(label.className).toContain('text-clip');
  });

  it('keeps primary-tone create rows on the compact w-fit grid', () => {
    const row = getSidebarNavRowClassName({ tone: 'primary' });

    expect(row).toContain('w-fit');
    expect(row).not.toContain('w-full');
    expect(row).toContain('grid-cols-(--app-shell-sidebar-nav-grid)');
    expect(row).toContain('px-(--app-shell-sidebar-inset)');
    expect(row).not.toContain('grid-cols-[18px');
  });

  // JOV-5537 consolidation: this row is a button, so it exposes the active
  // state as aria-pressed (matching NavMenuItem's renderAsButton path and
  // the thread rows) and keeps the decorative icon out of the a11y tree.
  it('exposes active state to assistive tech and hides the decorative icon', () => {
    const TestIcon = (props: { className?: string }) => <svg {...props} />;

    render(
      <SidebarNavItem
        item={{ icon: TestIcon, label: 'Releases', active: true }}
        collapsed={false}
      />
    );

    const row = screen.getByRole('button', { name: 'Releases' });
    expect(row).toHaveAttribute('aria-pressed', 'true');
    expect(row.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('keeps collapsed navigation named and active', () => {
    const TestIcon = (props: { className?: string }) => <svg {...props} />;
    render(
      <SidebarNavItem
        item={{ icon: TestIcon, label: 'Releases', active: true }}
        collapsed
      />
    );
    expect(screen.getByRole('button', { name: 'Releases' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('does not mark an inactive row pressed', () => {
    const TestIcon = (props: { className?: string }) => <svg {...props} />;

    render(
      <SidebarNavItem
        item={{ icon: TestIcon, label: 'Releases' }}
        collapsed={false}
      />
    );

    expect(
      screen.getByRole('button', { name: 'Releases' })
    ).not.toHaveAttribute('aria-pressed');
  });
});

describe('SidebarNavItem design-system button', () => {
  it('renders the row through PlainButton with its own focus ring', () => {
    const TestIcon = (props: { className?: string }) => <svg {...props} />;
    render(
      <SidebarNavItem
        collapsed={false}
        item={{ label: 'Home', icon: TestIcon }}
      />
    );
    const row = screen.getByRole('button', { name: 'Home' });
    expect(row).toHaveAttribute('data-slot', 'plain-button');
    expect(row).toHaveClass('focus-visible:ring-ring/55');
    expect(row).not.toHaveClass('focus-visible:ring-focus');
  });
});

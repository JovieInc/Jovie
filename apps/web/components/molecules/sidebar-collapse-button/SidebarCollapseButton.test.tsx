import { TooltipShortcut } from '@jovie/ui';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

vi.mock('@jovie/ui', async importOriginal => ({
  ...(await importOriginal<typeof import('@jovie/ui')>()),
  TooltipShortcut: vi.fn(
    ({ children }: { readonly children: React.ReactNode }) => children
  ),
}));

const sidebar = vi.hoisted(() => ({ isPreview: false }));
vi.mock('@/components/shell/SidebarContext', () => ({
  useSidebar: () => ({
    toggleSidebar: vi.fn(),
    state: 'open' as const,
    isPreview: sidebar.isPreview,
    open: !sidebar.isPreview,
  }),
}));

import { SidebarCollapseButton } from './SidebarCollapseButton';

describe('SidebarCollapseButton', () => {
  it('routes the shell control through the canonical icon-button contract (JOV-3959)', async () => {
    // The shell renders the rail this control names in aria-controls.
    const { container } = render(
      <>
        <nav id='shell-left-rail' aria-label='Sidebar' />
        <SidebarCollapseButton />
      </>
    );

    const button = screen.getByRole('button', { name: /collapse sidebar/i });

    expect(button).toHaveClass(
      'bg-transparent',
      'rounded-full',
      'h-7',
      'w-7',
      'before:h-11',
      'before:w-11'
    );
    expect(button.className).not.toContain('aria-pressed:bg-');
    expect(button).toHaveAttribute('data-rail-toggle', 'left');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button.className).not.toMatch(/\bborder-(?:default|subtle|\[)/);
    expect(button.className).not.toContain('rounded-md');
    expect(button.className).not.toContain('hover:border-default');
    await expectNoA11yViolations(container);
  });

  it('keeps the collapse tooltip label without a keyboard hint', () => {
    render(<SidebarCollapseButton />);
    expect(vi.mocked(TooltipShortcut).mock.lastCall?.[0]).toMatchObject({
      label: 'Collapse sidebar',
      shortcut: undefined,
    });
  });

  it('shows the panel glyph from Pen while pinned, never a pin-off mark', () => {
    render(<SidebarCollapseButton />);
    const button = screen.getByRole('button', { name: /collapse sidebar/i });
    const icon = screen.getByTestId('sidebar-rail-toggle-icon');
    expect(button).toContainElement(icon);
    expect(icon).toHaveClass('lucide-rail-left-open');
    expect(icon.getAttribute('class') ?? '').not.toMatch(/pin/i);
  });

  it('offers Pin sidebar during a flyout peek and can opt out of peek triggers', () => {
    sidebar.isPreview = true;
    render(<SidebarCollapseButton previewTrigger={false} />);
    const button = screen.getByRole('button', { name: 'Pin sidebar' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(button).toHaveAttribute('data-rail-preview-trigger', 'false');
    sidebar.isPreview = false;
  });

  it('passes a glyph size through so the sidebar header can match its row', () => {
    render(
      <SidebarCollapseButton iconClassName='size-(--app-shell-sidebar-icon-size)' />
    );
    expect(screen.getByTestId('sidebar-rail-toggle-icon')).toHaveClass(
      'size-(--app-shell-sidebar-icon-size)'
    );
    expect(screen.getByTestId('sidebar-rail-toggle-icon')).not.toHaveClass(
      'size-3.5'
    );
  });
});

it('uses the outline panel skin for the pinned web rail and a pin in peek', () => {
  const { rerender } = render(<SidebarCollapseButton outlinePanel />);
  expect(screen.getByTestId('sidebar-rail-toggle-icon')).toHaveClass(
    'lucide-panel-left'
  );
  try {
    sidebar.isPreview = true;
    rerender(<SidebarCollapseButton outlinePanel />);
    expect(screen.getByTestId('sidebar-rail-toggle-icon')).toHaveClass(
      'lucide-pin'
    );
  } finally {
    sidebar.isPreview = false;
  }
});

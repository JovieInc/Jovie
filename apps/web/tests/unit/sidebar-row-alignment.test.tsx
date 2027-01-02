import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps, PropsWithChildren } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SidebarCollapsibleGroup } from '@/components/organisms/SidebarCollapsibleGroup';
import { SidebarGroupLabel } from '@/components/organisms/sidebar/group';
import {
  SidebarContent,
  SidebarHeader,
  SidebarSeparator,
} from '@/components/organisms/sidebar/layout';
import {
  getSidebarNavIconClassName,
  getSidebarNavRowClassName,
} from '@/components/shell/SidebarNavItem';

type SidebarGroupProps = PropsWithChildren<{ className?: string }>;
type SidebarGroupContentProps = PropsWithChildren<{ className?: string }>;
type SidebarMenuProps = PropsWithChildren;
type SidebarMenuItemProps = PropsWithChildren;
type SidebarMenuButtonProps = ComponentProps<'button'> & { isActive?: boolean };

vi.mock('@/components/organisms/sidebar', () => ({
  SidebarGroup: ({ children, className }: SidebarGroupProps) => (
    <div data-testid='sidebar-group' className={className}>
      {children}
    </div>
  ),
  SidebarGroupContent: ({ children, className }: SidebarGroupContentProps) => (
    <div data-testid='sidebar-group-content' className={className}>
      {children}
    </div>
  ),
  SidebarMenu: ({ children }: SidebarMenuProps) => <div>{children}</div>,
  SidebarMenuItem: ({ children }: SidebarMenuItemProps) => (
    <div>{children}</div>
  ),
  SidebarMenuButton: ({
    children,
    className,
    isActive: _isActive,
    ...props
  }: SidebarMenuButtonProps) => (
    <button type='button' className={className} {...props}>
      {children}
    </button>
  ),
}));

describe('Sidebar row alignment', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('aligns section labels to the shared label column', () => {
    render(<SidebarGroupLabel>General</SidebarGroupLabel>);

    const label = screen.getByText('General');
    expect(label.className).toContain('ps-(--app-shell-sidebar-seam-inset)');
    expect(label.className).toContain('pe-(--app-shell-sidebar-inset)');
    // Group labels use the opaque muted token. /90 measured under 4.5:1.
    expect(label.className).toContain('text-sidebar-muted');
    expect(label.className).not.toMatch(/text-sidebar-muted\/\d+/);
  });

  it('stages section labels on the rail-motion contract (JOV-4522)', () => {
    render(<SidebarGroupLabel>General</SidebarGroupLabel>);
    const label = screen.getByText('General');
    expect(label.className).toContain('motion-reduce:transition-none');
    expect(label.className).toContain(
      'group-data-[collapsible=icon]:-mt-(--app-shell-sidebar-row-height)'
    );
    expect(label.className).toContain(
      'group-data-[collapsible=icon]:opacity-0'
    );
  });

  it('marks collapsible section labels as staged rail labels', () => {
    render(
      <SidebarCollapsibleGroup label='General'>
        <div>Child</div>
      </SidebarCollapsibleGroup>
    );

    expect(screen.getByText('General')).toHaveAttribute(
      'data-rail-label',
      'true'
    );
  });

  it('aligns collapsible section headers to the shared inset', () => {
    render(
      <SidebarCollapsibleGroup label='General'>
        <div>Child</div>
      </SidebarCollapsibleGroup>
    );

    const header = screen.getByRole('button', { name: /general/i });
    const railLabel = screen.getByText('General');
    expect(header.className).toContain('px-(--app-shell-sidebar-inset)');
    expect(header.className).toContain('text-sidebar-muted');
    expect(header.className).not.toMatch(/text-sidebar-muted\/\d+/);
    expect(railLabel.className).toContain('text-sidebar-muted');
    expect(railLabel.className).not.toMatch(/text-sidebar-muted\/\d+/);
  });

  it('can default a persisted collapsible section closed without removing its slot', () => {
    const { container } = render(
      <SidebarCollapsibleGroup
        label='Admin'
        defaultOpen={false}
        storageKey='dashboard.admin'
      >
        <div>People</div>
      </SidebarCollapsibleGroup>
    );

    const button = screen.getByRole('button', { name: /admin/i });
    const body = container.querySelector('[inert]');

    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(body?.className).toContain('grid-rows-[0fr]');
    expect(body?.className).toContain('opacity-0');
  });

  it('persists collapsible section state by storage key', () => {
    const { unmount } = render(
      <SidebarCollapsibleGroup
        label='Artist'
        defaultOpen={false}
        storageKey='dashboard.artist-workspace'
      >
        <div>Profile</div>
      </SidebarCollapsibleGroup>
    );

    fireEvent.click(screen.getByRole('button', { name: /artist/i }));
    expect(
      localStorage.getItem('jovie:sidebar-section:dashboard.artist-workspace')
    ).toBe('open');

    unmount();

    render(
      <SidebarCollapsibleGroup
        label='Artist'
        defaultOpen={false}
        storageKey='dashboard.artist-workspace'
      >
        <div>Profile</div>
      </SidebarCollapsibleGroup>
    );

    expect(screen.getByRole('button', { name: /artist/i })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
  });

  it('keeps shell sidebar wrapper spacing on the same token grid', () => {
    const { container } = render(
      <>
        <SidebarHeader>Header</SidebarHeader>
        <SidebarContent>Content</SidebarContent>
        <SidebarSeparator />
      </>
    );

    const header = container.querySelector('[data-sidebar="header"]');
    const content = container.querySelector('[data-sidebar="content"]');
    const separator = container.querySelector('[role="separator"]');

    expect(header?.getAttribute('class')).toContain(
      'px-(--app-shell-sidebar-inset)'
    );
    expect(content?.getAttribute('class')).toContain('px-0');
    expect(separator?.getAttribute('class')).toContain(
      'mx-(--app-shell-sidebar-inset)'
    );
  });

  it('keeps nav-row chrome borderless in resting, hover, and active states', () => {
    // #13217: sidebar nav rows are borderless — active state is a filled
    // background only. No resting border, no hover border, no active border
    // or border-by-inset-ring shadow may reappear on the canonical row chrome.
    for (const row of [
      getSidebarNavRowClassName({}),
      getSidebarNavRowClassName({ active: true }),
      getSidebarNavRowClassName({ tone: 'primary' }),
    ]) {
      expect(row).not.toContain('border-transparent');
      expect(row).not.toContain('border-sidebar-border');
      expect(row).not.toContain('hover:border');
      expect(row).not.toContain('inset_0_0_0_1px');
      expect(row).not.toMatch(/(?:^|\s)border(?:\s|$)/);
    }
  });

  it('shares the shell nav row and icon chrome helpers', () => {
    const rowClassName = getSidebarNavRowClassName({});
    const activeRowClassName = getSidebarNavRowClassName({ active: true });
    const iconClassName = getSidebarNavIconClassName({});

    expect(rowClassName).toContain('h-(--app-shell-sidebar-row-height)');
    expect(rowClassName).toContain('px-(--app-shell-sidebar-inset)');
    expect(rowClassName).toContain('gap-x-(--app-shell-sidebar-icon-gap)');
    expect(rowClassName).toContain('grid-cols-(--app-shell-sidebar-nav-grid)');
    expect(rowClassName).not.toContain('grid-cols-[18px');
    expect(rowClassName).not.toContain('before:');
    expect(rowClassName).not.toContain('after:');
    expect(rowClassName).toContain('text-xs');
    expect(rowClassName).toContain('font-normal');
    expect(rowClassName).toContain('hover:bg-sidebar-accent');
    expect(rowClassName).toContain('text-sidebar-item-foreground');
    expect(rowClassName).not.toContain('text-sidebar-muted/80');
    expect(getSidebarNavRowClassName({ nested: true })).not.toContain(
      'text-sidebar-muted/65'
    );
    expect(activeRowClassName).toContain('bg-sidebar-accent-active');
    expect(activeRowClassName).toContain('text-primary-token');
    expect(activeRowClassName).toContain('font-medium');
    expect(activeRowClassName).not.toContain('shadow-(--sidebar-active-glow)');
    expect(activeRowClassName).not.toContain('inset_2px_0');
    expect(iconClassName).toContain('size-(--app-shell-sidebar-icon-size)');
    expect(iconClassName).toContain('text-sidebar-muted/70');
    expect(getSidebarNavIconClassName({ active: true })).toContain(
      'text-accent-teal!'
    );
  });
});

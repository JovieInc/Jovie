import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { EntitySidebarShell } from './EntitySidebarShell';

vi.mock('@/components/molecules/drawer/RightDrawer', async () => ({
  RightDrawer: (await import('./drawer.fixtures')).MockRightDrawer,
}));

const TABS = (
  <div role='tablist' aria-label='Entity tabs'>
    <button type='button' role='tab' aria-selected='true'>
      Overview
    </button>
  </div>
);

describe('EntitySidebarShell', () => {
  it.each(['shell', 'child'] as const)(
    'owns one inset for identity, fields and footer with %s scrolling',
    scrollStrategy => {
      const { container } = render(
        <EntitySidebarShell
          isOpen
          ariaLabel='Contact'
          headerMode='minimal'
          scrollStrategy={scrollStrategy}
          entityHeader={<span>Name</span>}
          footer={<span>Save</span>}
        >
          <h3>Details</h3>
          <span>Email</span>
        </EntitySidebarShell>
      );
      const workspace = container.querySelector('[data-right-rail-workspace]');
      expect(workspace).toHaveClass('px-3', 'lg:px-4');
      expect(workspace).not.toHaveClass('lg:px-0');
      for (const text of ['Name', 'Details', 'Email', 'Save']) {
        const item = screen.getByText(text);
        expect(workspace).toContainElement(item);
        for (
          let node = item.parentElement;
          node && node !== workspace;
          node = node.parentElement
        ) {
          if (
            node.hasAttribute('data-scroll-strategy') &&
            scrollStrategy === 'shell'
          ) {
            expect(node).toHaveClass(
              'max-lg:-mx-3',
              'max-lg:px-3',
              'lg:-mx-4',
              'lg:px-4'
            );
          } else {
            expect(node).not.toHaveClass('px-3');
          }
        }
      }
    }
  );

  it('renders the standard chrome: title bar, pinned entity header, tabs, body', async () => {
    const { container } = render(
      <EntitySidebarShell
        isOpen
        ariaLabel='Release details'
        title='Release details'
        entityHeader={<div data-testid='fixture-entity-header'>Afterglow</div>}
        tabs={TABS}
        onClose={vi.fn()}
      >
        <div data-testid='fixture-body'>Inspector content</div>
      </EntitySidebarShell>
    );
    expect(screen.getByText('Release details')).toBeInTheDocument();
    expect(screen.getByTestId('fixture-entity-header')).toBeInTheDocument();
    expect(screen.getByTestId('fixture-body')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('leaves inspector elevation with RightDrawer by default', () => {
    render(
      <EntitySidebarShell isOpen ariaLabel='Details drawer' title='Details'>
        <p>Body content</p>
      </EntitySidebarShell>
    );

    const workspace = screen
      .getByTestId('right-drawer')
      .querySelector('[data-right-rail-workspace]');
    expect(workspace).toHaveAttribute('data-surface-variant', 'flat');
    expect(workspace?.querySelector('[data-variant="card"]')).toBeNull();
    expect(workspace).not.toHaveClass('rounded-(--linear-app-shell-radius)');
  });

  it('keeps the tab divider transparent within the shared surface', () => {
    render(
      <EntitySidebarShell
        isOpen
        ariaLabel='Release details'
        title='Release details'
        tabs={TABS}
        onClose={vi.fn()}
      >
        <div>Inspector content</div>
      </EntitySidebarShell>
    );
    const divider = screen.getByRole('tablist').parentElement;
    expect(divider?.className).toContain('border-t');
    expect(divider?.className).toContain('border-transparent');
    expect(divider?.className).not.toContain('border-(--app-shell-frame-seam)');
  });

  it('preserves the header band geometry without another border', () => {
    const { container } = render(
      <EntitySidebarShell
        isOpen
        ariaLabel='Release details'
        title='Release details'
        tabs={TABS}
        onClose={vi.fn()}
      >
        <div>Inspector content</div>
      </EntitySidebarShell>
    );
    const band = container.querySelector('[data-entity-sidebar-header-band]');
    expect(band).toHaveClass('pb-px', 'bg-transparent');
    expect(band?.className).not.toMatch(/(^|\s)border(-|\s|$)/);
    expect(band).toContainElement(screen.getByRole('tablist'));
  });

  it('shows the empty state instead of the entity and tabs', async () => {
    const { container } = render(
      <EntitySidebarShell
        isOpen
        ariaLabel='Release details'
        title='Release details'
        isEmpty
        emptyMessage='Select a release to see details.'
      >
        <div data-testid='fixture-body'>Inspector content</div>
      </EntitySidebarShell>
    );
    expect(
      screen.getByText('Select a release to see details.')
    ).toBeInTheDocument();
    expect(screen.queryByTestId('fixture-body')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('lets a transient preview request the overlay; pinned rails push', () => {
    const { rerender } = render(
      <EntitySidebarShell
        isOpen
        ariaLabel='Release details'
        presentation='push'
      >
        <div>Inspector content</div>
      </EntitySidebarShell>
    );
    const drawer = screen.getByTestId('right-drawer');
    expect(drawer).toHaveAttribute('data-rail-presentation', 'push');
    rerender(
      <EntitySidebarShell
        isOpen
        ariaLabel='Release details'
        presentation='overlay'
      >
        <div>Inspector content</div>
      </EntitySidebarShell>
    );
    expect(drawer).toHaveAttribute('data-rail-presentation', 'overlay');
  });

  it('closes on Escape through the shell keyboard handler', () => {
    const onClose = vi.fn();
    render(
      <EntitySidebarShell
        isOpen
        ariaLabel='Release details'
        title='Release details'
        onClose={onClose}
      >
        <div>Inspector content</div>
      </EntitySidebarShell>
    );
    fireEvent.keyDown(screen.getByTestId('right-drawer'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('keeps Escape dismissal when minimal chrome is hidden and More actions holds focus', () => {
    const onClose = vi.fn();
    render(
      <EntitySidebarShell
        isOpen
        ariaLabel='Contact details'
        headerMode='minimal'
        hideMinimalHeaderBar
        onClose={onClose}
        entityHeader={
          <div>
            <button type='button' aria-label='More actions'>
              More actions
            </button>
          </div>
        }
      >
        <div>Inspector content</div>
      </EntitySidebarShell>
    );

    const moreActions = screen.getByRole('button', { name: 'More actions' });
    moreActions.focus();
    expect(moreActions).toHaveFocus();
    expect(
      screen.queryByRole('button', { name: 'Close' })
    ).not.toBeInTheDocument();

    fireEvent.keyDown(screen.getByTestId('right-drawer'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe('EntitySidebarShell control heights (JOV-12567)', () => {
  it('sits on the 28px control and 44px bar contract', () => {
    const source = readFileSync(
      resolve(__dirname, './EntitySidebarShell.tsx'),
      'utf8'
    );

    expect(source).toContain("'min-h-(--app-shell-header-height)',");
    expect(source).toContain("'px-0'");
    expect(source).not.toContain('min-h-9 px-2.5 py-1');
  });
});

it('leaves width to RightDrawer', () => {
  type Props = import('react').ComponentProps<typeof EntitySidebarShell>;
  const callerCanSize: 'width' extends keyof Props ? true : false = false;
  expect(callerCanSize).toBe(false);
});

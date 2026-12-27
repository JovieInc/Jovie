import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { InspectorEmpty } from './InspectorEmpty';
import { InspectorLoading } from './InspectorLoading';
import { InspectorShell } from './InspectorRail';
import { InspectorRow } from './InspectorRow';
import { InspectorSection } from './InspectorSection';
import { InspectorTabs } from './InspectorTabs';
import { LIBRARY_INSPECTOR_TABS } from './inspector-tabs';

vi.mock('@/components/molecules/drawer/RightDrawer', () => ({
  RightDrawer: ({
    children,
    className,
    'data-testid': testId,
  }: {
    readonly children: ReactNode;
    readonly className?: string;
    readonly 'data-testid'?: string;
  }) => (
    <aside className={className} data-testid={testId ?? 'right-drawer'}>
      {children}
    </aside>
  ),
}));

describe('InspectorShell', () => {
  it('renders definition metadata with paired terms and descriptions', async () => {
    const { container } = render(
      <dl>
        <InspectorRow definitionList label='Lifecycle' value='Released' />
      </dl>
    );
    expect(container.querySelector('dl > div > dt')).toHaveTextContent(
      'Lifecycle'
    );
    expect(container.querySelector('dl > div > dd')).toHaveTextContent(
      'Released'
    );
    await expectNoA11yViolations(container);
  });

  it.each([false, true])(
    'hands focused content to its tab and respects subsequent focus movement (%s)',
    moved => {
      const props = {
        isOpen: true,
        ariaLabel: 'Release inspector',
        tabs: LIBRARY_INSPECTOR_TABS,
        activeTab: 'assets' as const,
        onTabChange: vi.fn(),
        tabsAriaLabel: 'Inspector tabs',
        children: <input aria-label='Asset note' defaultValue='Unsaved note' />,
      };
      const { rerender } = render(<InspectorShell {...props} />);
      const input = screen.getByRole('textbox', { name: 'Asset note' });
      input.focus();
      rerender(<InspectorShell {...props} isLoading />);
      expect(screen.getByRole('tab', { name: 'Assets' })).toHaveFocus();
      const rights = screen.getByRole('tab', { name: 'Rights' });
      if (moved) rights.focus();
      rerender(<InspectorShell {...props} />);
      expect(moved ? rights : input).toHaveFocus();
    }
  );

  it('preserves tab focus, selection, content state and scroll through a refresh', () => {
    const props = {
      isOpen: true,
      ariaLabel: 'Release inspector',
      tabs: LIBRARY_INSPECTOR_TABS,
      activeTab: 'assets' as const,
      onTabChange: vi.fn(),
      tabsAriaLabel: 'Inspector tabs',
      children: <input aria-label='Asset note' defaultValue='Unsaved note' />,
    };
    const { rerender } = render(<InspectorShell {...props} />);
    const tab = screen.getByRole('tab', { name: 'Assets' });
    const panel = screen.getByRole('tabpanel');
    const input = screen.getByRole('textbox', { name: 'Asset note' });
    fireEvent.change(input, { target: { value: 'Keep this edit' } });
    panel.scrollTop = 120;
    tab.focus();

    rerender(<InspectorShell {...props} isLoading />);
    expect(screen.getByRole('tab', { name: 'Assets' })).toBe(tab);
    expect(tab).toHaveFocus();
    expect(tab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toBe(panel);
    expect(panel).toHaveAttribute('aria-busy', 'true');
    expect(panel.scrollTop).toBe(120);
    expect(screen.queryByRole('textbox', { name: 'Asset note' })).toBeNull();

    rerender(<InspectorShell {...props} />);
    expect(screen.getByRole('textbox', { name: 'Asset note' })).toBe(input);
    expect(input).toHaveValue('Keep this edit');
    expect(panel.scrollTop).toBe(120);
    expect(tab).toHaveFocus();
    expect(panel).toHaveAttribute('aria-busy', 'false');
  });

  it('keeps the object header sticky and selects one real tab', async () => {
    const onTabChange = vi.fn();
    const { container } = render(
      <InspectorShell
        isOpen
        ariaLabel='Release inspector'
        objectHeader={<div data-testid='object-header'>Take Me Over</div>}
        tabs={LIBRARY_INSPECTOR_TABS}
        activeTab='details'
        onTabChange={onTabChange}
        tabsAriaLabel='Inspector tabs'
        testId='library-asset-drawer'
      >
        <InspectorSection title='Facts'>
          <InspectorRow label='Type' value='Single' />
        </InspectorSection>
      </InspectorShell>
    );

    const header = screen.getByTestId('entity-sidebar-entity-header');
    const tabs = screen.getByRole('tablist', { name: 'Inspector tabs' });
    const panel = screen.getByTestId('inspector-tab-panel');
    expect(panel).toHaveClass('-mx-3', 'px-3', 'lg:-mx-4', 'lg:px-4');
    // The internal scroll surface is keyboard-reachable (axe scrollable-region-focusable).
    expect(panel).toHaveAttribute('tabindex', '0');

    expect(header).toContainElement(screen.getByTestId('object-header'));
    expect(
      header.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      tabs.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    const selected = screen.getByRole('tab', { name: 'Details' });
    expect(selected).toHaveAttribute('aria-selected', 'true');
    expect(selected.className).toContain('rounded-full');
    expect(selected.className).toContain('bg-surface-3');
    expect(selected.className).not.toContain('border-b-2');

    expect(screen.getByRole('tab', { name: 'Assets' })).toHaveAttribute(
      'aria-selected',
      'false'
    );
    expect(
      screen.queryByRole('tab', { name: 'Presence' })
    ).not.toBeInTheDocument();
    expect(container.querySelector('[data-section-collapsible]')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Assets' }));
    expect(onTabChange).toHaveBeenCalledWith('assets');
    await expectNoA11yViolations(container);
  });

  it('moves selection with arrow keys and uses the canonical pill chrome', () => {
    const onTabChange = vi.fn();
    render(
      <>
        <InspectorTabs
          value='details'
          onValueChange={onTabChange}
          options={LIBRARY_INSPECTOR_TABS}
          ariaLabel='Direct inspector tabs'
        />
        <InspectorShell
          isOpen
          ariaLabel='Track inspector'
          tabs={LIBRARY_INSPECTOR_TABS}
          activeTab='details'
          onTabChange={onTabChange}
          tabsAriaLabel='Inspector tabs'
        >
          Details body
        </InspectorShell>
      </>
    );

    const tablist = screen.getByRole('tablist', { name: 'Inspector tabs' });
    fireEvent.keyDown(tablist, { key: 'ArrowRight' });
    expect(onTabChange).toHaveBeenCalledWith('assets');

    fireEvent.keyDown(tablist, { key: 'End' });
    expect(onTabChange).toHaveBeenCalledWith('rights');

    expect(tablist.className).toContain('rounded-full');
  });

  it('renders standardized empty and loading states', () => {
    const { rerender } = render(
      <InspectorShell
        isOpen
        ariaLabel='Empty inspector'
        tabs={LIBRARY_INSPECTOR_TABS}
        activeTab='details'
        onTabChange={() => undefined}
        tabsAriaLabel='Inspector tabs'
        isEmpty
        emptyMessage='Select a library item to view details.'
      >
        Hidden
      </InspectorShell>
    );

    expect(
      screen.getByText('Select a library item to view details.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.queryByText('Hidden')).not.toBeInTheDocument();

    rerender(
      <InspectorShell
        isOpen
        ariaLabel='Loading inspector'
        tabs={LIBRARY_INSPECTOR_TABS}
        activeTab='details'
        onTabChange={() => undefined}
        tabsAriaLabel='Inspector tabs'
        isLoading
      >
        Hidden
      </InspectorShell>
    );

    expect(screen.getByTestId('inspector-loading')).toBeInTheDocument();
    expect(screen.getByText('Loading inspector')).toBeInTheDocument();

    rerender(
      <InspectorSection title='Assets'>
        <InspectorEmpty message='No assets for this object.' />
        <InspectorRow label='ISRC' value='USRC17607839' />
        <InspectorLoading rows={2} />
      </InspectorSection>
    );

    expect(screen.getByTestId('inspector-empty')).toHaveTextContent(
      'No assets for this object.'
    );
    expect(screen.queryByRole('button', { name: 'Assets' })).toBeNull();
    const loading = screen.getByTestId('inspector-loading');
    expect(loading).toHaveAttribute('aria-busy', 'true');
    expect(loading.children).toHaveLength(3);
  });
});

it('leaves width to RightDrawer', () => {
  type Props = import('react').ComponentProps<typeof InspectorShell>;
  const callerCanSize: 'width' extends keyof Props ? true : false = false;
  expect(callerCanSize).toBe(false);
});

'use client';

import { TooltipProvider } from '@jovie/ui';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { TableFilterDropdown } from './TableFilterDropdown';

describe('TableFilterDropdown', () => {
  it('renders a labeled trigger without icon-only chrome', () => {
    render(
      <TooltipProvider>
        <TableFilterDropdown
          iconOnly={false}
          categories={[
            {
              id: 'status',
              label: 'Status',
              iconName: 'Hash',
              options: [{ id: 'todo', label: 'Todo' }],
              selectedIds: [],
              onToggle: vi.fn(),
            },
          ]}
        />
      </TooltipProvider>
    );

    expect(screen.getByRole('button', { name: 'Filter' })).toHaveTextContent(
      'Filter'
    );
  });

  it('renders the shared menu header contract inside submenu search panels', async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <TableFilterDropdown
          categories={[
            {
              id: 'status',
              label: 'Status',
              iconName: 'Hash',
              options: [{ id: 'todo', label: 'Todo', count: 2 }],
              selectedIds: ['todo'],
              onToggle: vi.fn(),
            },
          ]}
          headerLabel='Filter Tasks'
          shortcutHint='S'
        />
      </TooltipProvider>
    );

    await user.click(screen.getByRole('button', { name: 'Filter' }));
    await user.click(screen.getByRole('button', { name: /^Status/ }));
    const surfaces = document.querySelectorAll('[data-menu-surface="toolbar"]');
    const submenuSurface = surfaces.item(surfaces.length - 1);

    expect(submenuSurface).toBeTruthy();
    expect(
      within(submenuSurface as HTMLElement).getByText('Filter Tasks')
    ).toBeInTheDocument();
    expect(
      within(submenuSurface as HTMLElement).getByText('S')
    ).toBeInTheDocument();
    expect(
      (submenuSurface as HTMLElement).querySelector('[data-menu-header]')
    ).toBeTruthy();
  });

  it("shows 'No options found' when the search filters options down to zero", async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <TableFilterDropdown
          categories={[
            {
              id: 'status',
              label: 'Status',
              iconName: 'Hash',
              options: [{ id: 'todo', label: 'Todo' }],
              selectedIds: [],
              onToggle: vi.fn(),
            },
          ]}
        />
      </TooltipProvider>
    );

    await user.click(screen.getByRole('button', { name: 'Filter' }));
    await user.click(screen.getByRole('button', { name: /^Status/ }));
    fireEvent.change(screen.getByPlaceholderText('Search Status'), {
      target: { value: 'zzz-no-match' },
    });

    expect(screen.getByText('No options found')).toBeInTheDocument();
    expect(screen.queryByText('Todo')).not.toBeInTheDocument();
  });
});

describe('TableFilterDropdown a11y (JOV-8873)', () => {
  it('renders an empty message without a focusable option', async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <TableFilterDropdown categories={[]} emptyMessage='No filters yet' />
      </TooltipProvider>
    );
    await user.click(screen.getByRole('button', { name: 'Filter' }));
    const dialog = screen.getByRole('dialog', { name: 'Filter' });
    expect(dialog).toHaveTextContent('No filters yet');
    expect(within(dialog).queryByRole('button')).toBeNull();
  });

  it('keeps the trigger interactive while the menu is closed', () => {
    render(
      <TooltipProvider>
        <TableFilterDropdown categories={[]} />
      </TooltipProvider>
    );
    expect(screen.getByRole('button', { name: 'Filter' })).not.toHaveAttribute(
      'inert'
    );
  });
});

function InteractiveFilters() {
  const [selected, setSelected] = useState(true);
  return (
    <TooltipProvider>
      <TableFilterDropdown
        categories={[
          {
            id: 'status',
            label: 'Status',
            iconName: 'Hash',
            options: [{ id: 'active', label: 'Active' }],
            selectedIds: selected ? ['active'] : [],
            onToggle: () => setSelected(current => !current),
          },
        ]}
        onClearAll={() => setSelected(false)}
      />
    </TooltipProvider>
  );
}

describe('TableFilterDropdown keyboard focus', () => {
  it('restores focus after Escape without changing selection', async () => {
    const user = userEvent.setup();
    render(<InteractiveFilters />);
    const trigger = screen.getByRole('button', { name: 'Filter' });
    trigger.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-pressed', 'true');
  });

  it('closes and restores focus when Clear All removes its own button', async () => {
    const user = userEvent.setup();
    render(<InteractiveFilters />);
    const trigger = screen.getByRole('button', { name: 'Filter' });
    trigger.focus();
    await user.keyboard('{Enter}');
    await user.tab();
    expect(
      screen.getByRole('button', { name: 'Clear All Filters' })
    ).toHaveFocus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-pressed', 'false');
  });
});

describe('TableFilterDropdown accessibility', () => {
  it('has no axe violations on the toolbar trigger', async () => {
    const { container } = render(
      <TooltipProvider>
        <TableFilterDropdown
          iconOnly={false}
          categories={[
            {
              id: 'status',
              label: 'Status',
              iconName: 'Hash',
              options: [{ id: 'todo', label: 'Todo' }],
              selectedIds: [],
              onToggle: vi.fn(),
            },
          ]}
        />
      </TooltipProvider>
    );
    await expectNoA11yViolations(container);
  });
});

import { TooltipProvider } from '@jovie/ui';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { TableFilterDropdown } from './TableFilterDropdown';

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
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-pressed', 'true');
  });

  it('closes and restores focus when Clear All removes its own menu item', async () => {
    const user = userEvent.setup();
    render(<InteractiveFilters />);
    const trigger = screen.getByRole('button', { name: 'Filter' });
    trigger.focus();
    await user.keyboard('{Enter}{End}');
    expect(
      screen.getByRole('menuitem', { name: 'Clear All Filters' })
    ).toHaveFocus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-pressed', 'false');
  });
});

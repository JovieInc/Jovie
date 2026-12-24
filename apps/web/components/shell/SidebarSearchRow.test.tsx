import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  HeaderActionsProvider,
  useHeaderActions,
} from '@/contexts/HeaderActionsContext';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { SidebarSearchRow } from './SidebarSearchRow';

function PaletteState() {
  const { isCommandPaletteOpen } = useHeaderActions();
  return <output>{isCommandPaletteOpen ? 'open' : 'closed'}</output>;
}

describe('SidebarSearchRow', () => {
  it('is the global search, opening the same palette as Command-K', async () => {
    const { container } = render(
      <HeaderActionsProvider>
        <SidebarSearchRow />
        <PaletteState />
      </HeaderActionsProvider>
    );

    const row = document.querySelector('[data-sidebar-search-row]');
    expect(row).toHaveAttribute('data-sidebar-search-row', 'global');
    expect(row).toHaveClass('h-(--sidebar-search-height)');
    const trigger = screen.getByRole('button', { name: 'Search Jovie' });
    expect(trigger).toHaveAttribute('aria-keyshortcuts', 'Meta+K');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('status')).toHaveTextContent('closed');

    fireEvent.click(trigger);
    expect(screen.getByRole('status')).toHaveTextContent('open');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(trigger);
    expect(screen.getByRole('status')).toHaveTextContent('closed');
    await expectNoA11yViolations(container);
  });

  it('is the page filter when the page gives one, in the same row', async () => {
    const onChange = vi.fn();
    const { container } = render(
      <SidebarSearchRow
        search={{
          label: 'Filter Tasks',
          placeholder: 'Filter tasks',
          value: 'frost',
          onChange,
        }}
      />
    );

    const row = document.querySelector('[data-sidebar-search-row]');
    expect(row).toHaveAttribute('data-sidebar-search-row', 'filter');
    const input = screen.getByRole('searchbox', { name: 'Filter Tasks' });
    fireEvent.change(input, { target: { value: 'frost pitch' } });
    expect(onChange).toHaveBeenCalledWith('frost pitch');
    fireEvent.click(screen.getByRole('button', { name: 'Clear Filter Tasks' }));
    expect(onChange).toHaveBeenLastCalledWith('');
    expect(screen.queryByRole('button', { name: 'Search Jovie' })).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('draws the magnifier on the icon column in both modes', () => {
    render(
      <HeaderActionsProvider>
        <SidebarSearchRow />
      </HeaderActionsProvider>
    );
    const slot = document.querySelector(
      '[data-sidebar-search-row] svg'
    )?.parentElement;
    expect(slot).toHaveClass('w-(--sidebar-contextual-icon-column)');
    expect(
      document.querySelectorAll('.sidebar-search-trigger-label')
    ).toHaveLength(2);
  });

  it('keeps typed text and focus through a parent rerender and blur', async () => {
    function Host({ tick }: { readonly tick: number }) {
      const [value, setValue] = useState('');
      return (
        <div data-tick={tick}>
          <SidebarSearchRow
            search={{ label: 'Filter Tasks', value, onChange: setValue }}
          />
        </div>
      );
    }
    const { rerender } = render(<Host tick={0} />);
    const input = screen.getByRole('searchbox', { name: 'Filter Tasks' });
    await userEvent.type(input, 'frost');
    rerender(<Host tick={1} />);
    expect(input).toHaveValue('frost');
    expect(input).toHaveFocus();
    input.blur();
    rerender(<Host tick={2} />);
    expect(screen.getByRole('searchbox', { name: 'Filter Tasks' })).toHaveValue(
      'frost'
    );
  });
});

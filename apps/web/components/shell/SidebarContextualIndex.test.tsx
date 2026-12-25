import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { SidebarContextualIndex } from './SidebarContextualIndex';

function renderIndex(value = '') {
  const onChange = vi.fn();
  const onKeyDown = vi.fn();
  render(
    <SidebarContextualIndex
      search={{
        label: 'Filter Tasks',
        placeholder: 'Filter tasks',
        value,
        onChange,
        onKeyDown,
      }}
      nav={<nav aria-label='App'>icons</nav>}
    >
      <p>First Frost pitch</p>
    </SidebarContextualIndex>
  );
  return { onChange, onKeyDown };
}

describe('SidebarContextualIndex', () => {
  it('puts the nav in the icon column and the list beside it', () => {
    renderIndex();

    const rail = document.querySelector('[data-sidebar-contextual-rail]');
    expect(rail).not.toHaveAttribute('data-collapsible');
    expect(rail).toHaveAttribute('data-sidebar-contextual-rail', 'true');
    expect(rail).toHaveClass('w-(--sidebar-contextual-nav-width)');
    expect(rail).toContainElement(
      screen.getByRole('navigation', { name: 'App' })
    );
    expect(
      document.querySelector('[data-sidebar-contextual-list]')
    ).toHaveTextContent('First Frost pitch');
  });

  it('labels the search row and reports typing and keys', () => {
    const { onChange, onKeyDown } = renderIndex();

    const input = screen.getByRole('searchbox', { name: 'Filter Tasks' });
    fireEvent.change(input, { target: { value: 'frost' } });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(onChange).toHaveBeenCalledWith('frost');
    expect(onKeyDown).toHaveBeenCalled();
    expect(
      screen.queryByRole('button', { name: 'Clear Filter Tasks' })
    ).toBeNull();
  });

  it('draws the magnifier inside the field on the icon column, and lets the rail glow show', () => {
    renderIndex();

    const input = screen.getByRole('searchbox', { name: 'Filter Tasks' });
    const magnifier = document.querySelector(
      '[data-sidebar-contextual-search] svg'
    );
    const field = input.closest('.relative.min-w-0');
    expect(field).toContainElement(magnifier as HTMLElement);
    expect(magnifier?.closest('label')).toHaveClass(
      'absolute',
      'w-(--sidebar-contextual-icon-column)'
    );
    expect(
      document.querySelector('[data-sidebar-contextual-search]')
    ).toHaveClass('px-(--sidebar-contextual-edge)');
    expect(
      document.querySelector('[data-sidebar-contextual-list]')
    ).toHaveClass('pe-(--sidebar-contextual-edge)');
    expect(
      document.querySelector('[data-sidebar-contextual-rail]')
    ).not.toHaveClass('overflow-hidden');
  });

  it('clears a query with the clear control', () => {
    const { onChange } = renderIndex('frost');

    fireEvent.click(screen.getByRole('button', { name: 'Clear Filter Tasks' }));
    expect(onChange).toHaveBeenCalledWith('');
  });

  it('keeps the global search in the same row when the page gives no filter', () => {
    render(
      <HeaderActionsProvider>
        <SidebarContextualIndex nav={<span />}>
          <p>List</p>
        </SidebarContextualIndex>
      </HeaderActionsProvider>
    );
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(
      document.querySelector('[data-sidebar-search-row="global"]')
    ).toContainElement(screen.getByRole('button', { name: 'Search Jovie' }));
  });

  it.each([
    ['empty', ''],
    ['filtering', 'frost'],
  ])('has no a11y violations when %s', async (_label, value) => {
    const { container } = render(
      <SidebarContextualIndex
        search={{ label: 'Filter Tasks', value, onChange: vi.fn() }}
        nav={<nav aria-label='App'>icons</nav>}
      >
        <p>First Frost pitch</p>
      </SidebarContextualIndex>
    );
    await expectNoA11yViolations(container);
  });

  it('keeps typed text and focus through a parent rerender and blur', async () => {
    function Host() {
      const [value, setValue] = useState('');
      const [ticks, setTicks] = useState(0);
      return (
        <>
          <button type='button' onClick={() => setTicks(ticks + 1)}>
            Rerender {ticks}
          </button>
          <SidebarContextualIndex
            search={{ label: 'Filter Tasks', value, onChange: setValue }}
            nav={<span />}
          >
            <p>List</p>
          </SidebarContextualIndex>
        </>
      );
    }
    const user = userEvent.setup();
    render(<Host />);
    const input = screen.getByRole('searchbox', { name: 'Filter Tasks' });
    await user.type(input, 'first frost');
    fireEvent.click(screen.getByRole('button', { name: 'Rerender 0' }));
    expect(input).toHaveValue('first frost');
    input.focus();
    expect(screen.getByRole('searchbox', { name: 'Filter Tasks' })).toBe(input);
    expect(input).toHaveValue('first frost');
    expect(input).toHaveFocus();
    fireEvent.blur(input);
    expect(input).toHaveValue('first frost');
  });
});

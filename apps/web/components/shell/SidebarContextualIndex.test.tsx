import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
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
    expect(rail).toHaveAttribute('data-collapsible', 'icon');
    expect(rail).toHaveClass('w-(--sidebar-width-icon)');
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

  it('clears a query with the clear control', () => {
    const { onChange } = renderIndex('frost');

    fireEvent.click(screen.getByRole('button', { name: 'Clear Filter Tasks' }));
    expect(onChange).toHaveBeenCalledWith('');
  });

  it('omits the search row when the page gives none', () => {
    render(
      <SidebarContextualIndex nav={<span />}>
        <p>List</p>
      </SidebarContextualIndex>
    );
    expect(screen.queryByRole('searchbox')).toBeNull();
  });
});

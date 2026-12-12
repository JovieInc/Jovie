// Drift T2.1: IconButton alias retirement — callsite migration coverage.
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { FilterCheckboxItem } from './FilterCheckboxItem';
import { FilterSearchInput } from './FilterSearchInput';

describe('FilterSearchInput', () => {
  it('composes CompositeField + HostDrawnInput (single focus owner)', () => {
    const { container } = render(
      <FilterSearchInput value='' onChange={vi.fn()} onClear={vi.fn()} />
    );
    expect(
      container.querySelector('[data-component="composite-field"]')
    ).toHaveAttribute('data-filter-search-input');
    const input = screen.getByRole('textbox');
    expect(input).toHaveAttribute('data-host-drawn');
    expect(input.className).not.toMatch(/focus-visible:ring-/);
    expect(input.className).toMatch(/min-w-0/);
  });

  it('renders a clear control when the query is non-empty', async () => {
    const user = userEvent.setup();
    const onClear = vi.fn();
    render(
      <FilterSearchInput value='alpha' onChange={vi.fn()} onClear={onClear} />
    );
    await user.click(screen.getByRole('button', { name: 'Clear Search' }));
    expect(onClear).toHaveBeenCalledOnce();
  });

  it('moves into the first checkbox in a dialog-scoped filter', async () => {
    const user = userEvent.setup();
    render(
      <dialog open aria-label='Filter' data-filter-options-scope=''>
        <FilterSearchInput value='' onChange={vi.fn()} onClear={vi.fn()} />
        <FilterCheckboxItem
          label='Todo'
          checked={false}
          withinMenu={false}
          onCheckedChange={vi.fn()}
        />
      </dialog>
    );
    await user.tab();
    expect(screen.getByRole('textbox')).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('checkbox', { name: 'Todo' })).toHaveFocus();
  });
});

describe('FilterSearchInput accessibility', () => {
  it('has no axe violations empty and filled', async () => {
    const empty = render(
      <FilterSearchInput value='' onChange={vi.fn()} onClear={vi.fn()} />
    );
    await expectNoA11yViolations(empty.container);
    empty.unmount();

    const filled = render(
      <FilterSearchInput value='genre' onChange={vi.fn()} onClear={vi.fn()} />
    );
    await expectNoA11yViolations(filled.container);
  });
});

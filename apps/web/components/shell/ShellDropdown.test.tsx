import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { expectTertiaryNotQuaternary } from '@/tests/utils/muted-text-token';
import { ShellDropdown } from './ShellDropdown';

describe('ShellDropdown', () => {
  it('renders a plain menu without a filter when not searchable', () => {
    render(
      <ShellDropdown
        trigger={<button type='button'>Actions</button>}
        defaultOpen
        modal={false}
      >
        <ShellDropdown.Item label='Rename' onSelect={vi.fn()} />
      </ShellDropdown>
    );
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(screen.getByRole('menu')).toHaveClass('p-1', 'bg-surface-elevated');
    // Menu-role content keeps Radix's vertical orientation (valid on menu).
    expect(screen.getByRole('menu')).toHaveAttribute(
      'aria-orientation',
      'vertical'
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(
      screen.queryByRole('textbox', { name: 'Filter Dropdown Items' })
    ).toBeNull();
  });

  it('wraps a searchable menu in a named dialog with a clearable named filter', async () => {
    render(
      <ShellDropdown
        trigger={<button type='button'>Choose a platform</button>}
        defaultOpen
        modal={false}
        searchable
      >
        <ShellDropdown.Item label='Spotify' onSelect={vi.fn()} />
        <ShellDropdown.Item label='Apple Music' onSelect={vi.fn()} />
      </ShellDropdown>
    );
    expect(screen.getByRole('dialog')).toHaveAttribute(
      'aria-label',
      'Filter Menu'
    );
    // role="dialog" must not carry aria-orientation (aria-allowed-attr).
    expect(screen.getByRole('dialog')).not.toHaveAttribute('aria-orientation');
    expect(screen.getByRole('menu')).toBeInTheDocument();
    const filter = screen.getByLabelText('Filter Dropdown Items');
    // The CompositeField owns the focus ring around icon, input and clear.
    expect(
      filter.closest('[data-component="composite-field"]')
    ).toHaveAttribute('data-surface', 'shell');
    expect(filter.parentElement).toHaveClass('px-2.5', 'gap-2');
    expect(filter.previousElementSibling).toHaveClass('size-4');
    fireEvent.change(filter, { target: { value: 'zzzz' } });
    expect(await screen.findByRole('status')).toHaveTextContent('No matches');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    fireEvent.change(filter, { target: { value: 'spot' } });
    expect(await screen.findByRole('menu')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear Filter' }));
    expect(filter).toHaveValue('');
  });

  it('keeps the full accessible name with the count at the end of the shared radio row', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <ShellDropdown
        trigger={<button type='button'>Identity</button>}
        modal={false}
      >
        <ShellDropdown.RadioGroup value='all' onValueChange={onValueChange}>
          <ShellDropdown.RadioItem value='all' label='All People (1,204)' />
          <ShellDropdown.RadioItem value='known' label='Identified (312)' />
        </ShellDropdown.RadioGroup>
      </ShellDropdown>
    );
    await user.click(screen.getByRole('button', { name: 'Identity' }));
    const row = screen.getByRole('menuitemradio', {
      name: 'All People (1,204)',
      checked: true,
    });
    expect(row).toHaveClass(
      'rounded-(--system-b-radius-overlay-inner)',
      'gap-2'
    );
    expect(screen.getByText('(1,204)')).toHaveClass('tabular-nums');
    await user.keyboard('{End}{Enter}');
    expect(onValueChange).toHaveBeenCalledWith('known');
  });
});

describe('ShellDropdown muted text token', () => {
  it('renders muted text with text-tertiary-token and no quaternary text class', () => {
    render(
      <ShellDropdown
        trigger={<button type='button'>Actions</button>}
        defaultOpen
        modal={false}
      >
        <ShellDropdown.Sub>
          <ShellDropdown.SubTrigger label='More' description='Other options' />
        </ShellDropdown.Sub>
      </ShellDropdown>
    );
    expectTertiaryNotQuaternary();
  });
});

function SearchableMenu() {
  return (
    <ShellDropdown
      trigger={<button type='button'>Choose a platform</button>}
      defaultOpen
      modal={false}
      searchable
    >
      <ShellDropdown.Item label='Spotify' onSelect={vi.fn()} />
      <ShellDropdown.Item label='Apple Music' onSelect={vi.fn()} />
    </ShellDropdown>
  );
}

describe('ShellDropdown filter input retention', () => {
  it('keeps the typed filter and focus across a parent re-render', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<SearchableMenu />);
    const input = screen.getByRole('textbox', {
      name: 'Filter Dropdown Items',
    });
    await user.click(input);
    await user.type(input, 'app');
    expect(input).toHaveValue('app');
    expect(input).toHaveFocus();

    rerender(<SearchableMenu />);

    const after = screen.getByRole('textbox', {
      name: 'Filter Dropdown Items',
    });
    expect(after).toHaveValue('app');
    expect(after).toHaveFocus();
    expect(screen.queryByText('Spotify')).toBeNull();
    expect(screen.getByText('Apple Music')).toBeInTheDocument();
  });
});

describe('ShellDropdown accessibility', () => {
  it('has no axe violations in a searchable menu', async () => {
    render(<SearchableMenu />);
    // Radix portals the menu content to document.body.
    await expectNoA11yViolations(document.body);
  });
});

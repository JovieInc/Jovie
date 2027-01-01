import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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

  it('shares the DS menu row geometry: concentric radius and 8px icon gap', () => {
    // Surface is --radius-xl with a --space-1 inset, so rows take the
    // matching inner radius, like OVERLAY_ITEM_RADIUS in packages/ui.
    const css = readFileSync(
      resolve(__dirname, '../../styles/system-b-app.css'),
      'utf8'
    );
    const row = /:where\(\.system-b-shell-dropdown-row\) \{[^}]*\}/.exec(
      css
    )?.[0];
    expect(row).toContain(
      'border-radius: var(--system-b-radius-overlay-inner);'
    );
    expect(row).toContain('gap: var(--space-2);');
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
          <ShellDropdown.SubTrigger label='More' />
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

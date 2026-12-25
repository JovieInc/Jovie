import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/image', () => ({
  default: ({ alt, src }: { alt: string; src: string }) => (
    <span data-alt={alt} data-src={src} />
  ),
}));

import { CommandPalettePanel } from './CommandPalettePanel';

describe('CommandPalettePanel', () => {
  it('shows the default registry groups with Profile ungated and capped at five per group', () => {
    render(<CommandPalettePanel />);

    const input = screen.getByRole('combobox', {
      name: 'Command Palette Search',
    });
    expect(input).toBeVisible();
    // Marketing critic square-focus-ring: the rounded frame owns focus, not the bare input.
    expect(input).toHaveAttribute('data-host-drawn', '');
    expect(input.closest('[data-component="composite-field"]')).toHaveAttribute(
      'data-shape',
      'md'
    );
    expect(screen.getAllByRole('option')).toHaveLength(10);
    expect(screen.getByRole('option', { name: /^Home/ })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByRole('option', { name: /^Work/ })).toBeVisible();
    expect(screen.getByRole('option', { name: /^Audience/ })).toBeVisible();
    expect(screen.queryByRole('option', { name: /^Contacts/ })).toBeNull();
    expect(
      screen.getByRole('option', { name: /^Profile/ })
    ).toHaveAccessibleName(/^Profile.*Who you are and how you are represented/);
    expect(screen.getByRole('option', { name: /^Insights/ })).toBeVisible();
    expect(
      screen.getByRole('option', { name: /^Generate pitch/ })
    ).toBeVisible();
    expect(
      screen.getByRole('option', { name: /^Remove social link/ })
    ).toBeVisible();
    expect(screen.queryByRole('option', { name: /^Settings/ })).toBeNull();
    expect(screen.queryByRole('option', { name: /^Send feedback/ })).toBeNull();
    expect(screen.queryByText('Artists')).toBeNull();
    expect(
      screen.getByText(
        'Showing top five per group. Type to search all results.'
      )
    ).toBeVisible();
  });

  it('searches past the default cap and commits the highlighted command', async () => {
    const user = userEvent.setup();
    render(<CommandPalettePanel />);

    const input = screen.getByRole('combobox', {
      name: 'Command Palette Search',
    });
    await user.type(input, 'settings');

    expect(screen.getByRole('option', { name: /^Settings/ })).toBeVisible();
    expect(
      screen.queryByText(
        'Showing top five per group. Type to search all results.'
      )
    ).toBeNull();

    await user.clear(input);
    await user.keyboard('{ArrowDown}{Enter}');

    expect(screen.getByTestId('shared-command-palette')).toHaveAttribute(
      'data-committed-command',
      'go-presence'
    );
    expect(screen.queryByText('Artists')).toBeNull();
  });

  it('commits a skill from the registry when its row is chosen', async () => {
    const user = userEvent.setup();
    render(<CommandPalettePanel />);

    await user.type(
      screen.getByRole('combobox', { name: 'Command Palette Search' }),
      'pitch'
    );
    await user.click(screen.getByRole('option', { name: /^Generate pitch/ }));

    expect(screen.getByTestId('shared-command-palette')).toHaveAttribute(
      'data-committed-command',
      'generateReleasePitch'
    );
  });

  it('shows the matching word when Contacts finds Audience (A049)', async () => {
    const user = userEvent.setup();
    render(<CommandPalettePanel />);
    await user.type(
      screen.getByRole('combobox', { name: 'Command Palette Search' }),
      'Contacts'
    );
    const option = screen.getByRole('option', { name: /^Audience/ });
    expect(option.textContent).toMatch(/Audience.{0,20}contacts/iu);
  });

  it('says when nothing in the registry matches', async () => {
    const user = userEvent.setup();
    render(<CommandPalettePanel />);

    await user.type(
      screen.getByRole('combobox', { name: 'Command Palette Search' }),
      'zzzzzz'
    );

    expect(screen.getByText('No matches.')).toBeVisible();
    // The empty-state hint is a disabled placeholder option (valid listbox
    // child); no selectable rows remain.
    expect(
      screen
        .queryAllByRole('option')
        .filter(row => row.getAttribute('aria-disabled') !== 'true')
    ).toHaveLength(0);
  });
});

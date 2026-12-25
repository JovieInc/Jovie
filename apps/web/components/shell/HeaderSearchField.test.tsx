import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

const header = vi.hoisted(() => ({
  isCommandPaletteOpen: false,
  openCommandPalette: vi.fn(),
}));

vi.mock('@/contexts/HeaderActionsContext', () => ({
  useHeaderActions: () => header,
}));

const { HeaderSearchField } = await import('./HeaderSearchField');

describe('HeaderSearchField', () => {
  it('opens the command palette from the top-bar field, advertising Meta+K', async () => {
    const { container } = render(<HeaderSearchField />);
    await expectNoA11yViolations(container);
    const field = screen.getByRole('button', { name: 'Search Jovie' });
    expect(field).toHaveAttribute('aria-keyshortcuts', 'Meta+K');
    await userEvent.click(field);
    expect(field).toHaveFocus();
    expect(header.openCommandPalette).toHaveBeenCalledTimes(1);
  });

  it('stays mounted but hidden while the palette owns the header seam', () => {
    header.isCommandPaletteOpen = true;
    render(<HeaderSearchField />);
    expect(screen.getByTestId('header-search-field')).toHaveAttribute('hidden');
    expect(screen.queryByRole('button', { name: 'Search Jovie' })).toBeNull();
    header.isCommandPaletteOpen = false;
  });

  it('carries the hook the sidebar search row uses to hide this copy (JOV-16959)', () => {
    render(<HeaderSearchField />);
    expect(screen.getByTestId('header-search-field')).toBe(
      screen.getByRole('button', { name: 'Search Jovie' })
    );
  });
});

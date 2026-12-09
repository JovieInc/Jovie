import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useRef } from 'react';
import { describe, expect, it } from 'vitest';
import { DashboardHeader } from '@/components/features/dashboard/organisms/DashboardHeader';
import { HeaderSearchField } from '@/components/shell/HeaderSearchField';
import {
  HeaderActionsProvider,
  useHeaderActions,
} from '@/contexts/HeaderActionsContext';

function Shell() {
  const { isCommandPaletteOpen, closeCommandPalette } = useHeaderActions();
  const paletteSearchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isCommandPaletteOpen) paletteSearchRef.current?.focus();
  }, [isCommandPaletteOpen]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (isCommandPaletteOpen && event.key === 'Escape') closeCommandPalette();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [closeCommandPalette, isCommandPaletteOpen]);

  return (
    <div>
      <DashboardHeader
        sidebarTrigger={
          <div data-app-shell-sidebar-mount='true'>
            <button type='button'>Sidebar control</button>
          </div>
        }
        breadcrumbs={[{ label: 'Work' }]}
        searchSurface={<HeaderSearchField />}
        commandPaletteHeader={
          isCommandPaletteOpen ? (
            <input
              ref={paletteSearchRef}
              type='search'
              aria-label='Command Palette Search'
            />
          ) : undefined
        }
      />
    </div>
  );
}

function setup() {
  const user = userEvent.setup();
  render(
    <HeaderActionsProvider>
      <Shell />
    </HeaderActionsProvider>
  );
  return { user, opener: screen.getByRole('button', { name: 'Search Jovie' }) };
}

describe('JOV-6506 composed Search focus', () => {
  it('restores the same Search button after a click delivered without native pointer focus', async () => {
    const { opener, user } = setup();
    expect(document.activeElement).toBe(document.body);
    fireEvent.click(opener);
    expect(
      screen.getByRole('searchbox', { name: 'Command Palette Search' })
    ).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Search Jovie' })).toBeNull();
    await user.keyboard('{Escape}');
    const restored = await screen.findByRole('button', {
      name: 'Search Jovie',
    });
    await waitFor(() => expect(restored).toHaveFocus());
    expect(restored).toBe(opener);
  });

  it('returns focus to the connected trigger after keyboard activation and Escape', async () => {
    const { opener, user } = setup();
    opener.focus();
    await user.keyboard('{Enter}');
    expect(
      screen.getByRole('searchbox', { name: 'Command Palette Search' })
    ).toHaveFocus();
    expect(opener.isConnected).toBe(true);
    expect(screen.queryByRole('button', { name: 'Search Jovie' })).toBeNull();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it('leaves focus on the sidebar when it already owns focus at close time', async () => {
    const { opener, user } = setup();
    const sidebar = screen.getByRole('button', { name: 'Sidebar control' });
    await user.click(opener);
    expect(
      screen.getByRole('searchbox', { name: 'Command Palette Search' })
    ).toHaveFocus();
    sidebar.focus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('searchbox')).toBeNull();
    await waitFor(() => expect(sidebar).toHaveFocus());
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    expect(sidebar).toHaveFocus();
  });
});

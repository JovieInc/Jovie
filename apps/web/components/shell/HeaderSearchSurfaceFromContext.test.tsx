import { TooltipProvider } from '@jovie/ui';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  HeaderActionsProvider,
  useHeaderActions,
} from '@/contexts/HeaderActionsContext';
import { HeaderSearchSurfaceFromContext } from './HeaderSearchSurfaceFromContext';
import { SIDEBAR_HEADER_ICON_BUTTON_CLASS } from './sidebar-header-icon-button';

function renderSurface(calm = false) {
  return render(
    <HeaderActionsProvider>
      <HeaderSearchSurfaceFromContext calm={calm} />
    </HeaderActionsProvider>
  );
}

function Probe() {
  const { isCommandPaletteOpen } = useHeaderActions();
  return <output>{isCommandPaletteOpen ? 'Open' : 'Closed'}</output>;
}

describe('HeaderSearchSurfaceFromContext', () => {
  it('renders the sidebar first-row field that toggles the one palette', async () => {
    render(
      <HeaderActionsProvider>
        <HeaderSearchSurfaceFromContext field />
        <Probe />
      </HeaderActionsProvider>
    );
    const trigger = screen.getByRole('button', { name: 'Search Jovie' });
    expect(trigger).toHaveAttribute('data-sidebar-search-trigger', 'true');
    expect(trigger).toHaveAttribute('aria-keyshortcuts', 'Meta+K');
    expect(trigger).toHaveClass('sidebar-search-trigger', 'rounded-full');
    expect(trigger.querySelector('kbd')?.textContent).toBe('');
    expect(screen.getByRole('status')).toHaveTextContent('Closed');
    await userEvent.click(trigger);
    expect(screen.getByRole('status')).toHaveTextContent('Open');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
  });

  it('renders the calm chat-search treatment used by the canonical rail', () => {
    renderSurface(true);

    const trigger = screen.getByRole('button', {
      name: 'Search chats in Jovie',
    });

    expect(trigger).toHaveAttribute('data-app-search-trigger', 'true');
    expect(screen.getByText('Search chats')).toBeVisible();
    // WCAG 2.5.3 Label in Name: the accessible name must contain the
    // visible trigger text (axe label-content-name-mismatch).
    expect(trigger.getAttribute('aria-label')).toContain('Search chats');
    // The decorative shortcut hint must not leak into the trigger's visible
    // text for axe label-content-name-mismatch: the kbd carries no DOM text
    // (the glyph is CSS-generated from data-shortcut-glyph), and the shortcut
    // stays programmatic via aria-keyshortcuts (releases-dashboard fixture
    // states, run 41143756572).
    expect(trigger).toHaveAttribute('aria-keyshortcuts', 'Meta+K');
    const kbd = trigger.querySelector('kbd');
    if (!kbd) throw new Error('expected the shortcut kbd hint');
    expect(kbd).toHaveAttribute('data-shortcut-glyph', '⌘K');
    expect(kbd.textContent).toBe('');
    expect(trigger.className).toContain('h-9');
    expect(trigger.className).toContain('rounded-full');
    expect(trigger.className).toContain('text-(length:--text-app)');
  });

  it('keeps the default compact Search label for the standard rail trigger', () => {
    renderSurface();

    expect(screen.getByText('Search')).toBeVisible();
    expect(screen.queryByText('Search chats')).toBeNull();
    expect(screen.getByRole('button', { name: 'Search Jovie' })).toHaveClass(
      'h-(--app-shell-sidebar-row-height)',
      'px-(--app-shell-sidebar-inset)',
      'gap-x-(--app-shell-sidebar-icon-gap)',
      'grid-cols-(--app-shell-sidebar-nav-grid)'
    );
  });

  it('opens and closes the existing shared search from the compact icon by keyboard', async () => {
    render(
      <HeaderActionsProvider>
        <div data-app-shell-sidebar-mount='true'>
          <HeaderSearchSurfaceFromContext compact />
          <button type='button'>Other destination</button>
        </div>
        <Probe />
      </HeaderActionsProvider>
    );
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Search Jovie' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('status')).toHaveTextContent('Open');
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('status')).toHaveTextContent('Closed');
    expect(
      screen.queryByText('Search', { exact: true })
    ).not.toBeInTheDocument();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('status')).toHaveTextContent('Open');
    await userEvent.click(
      screen.getByRole('button', { name: 'Other destination' })
    );
    expect(screen.getByRole('status')).toHaveTextContent('Closed');
  });

  it('shows the compact tooltip without a shortcut while keeping shortcut metadata', async () => {
    render(
      <HeaderActionsProvider>
        <HeaderSearchSurfaceFromContext compact />
      </HeaderActionsProvider>
    );

    await userEvent.tab();
    expect(
      screen.getByRole('button', { name: 'Search Jovie' })
    ).toHaveAttribute('aria-keyshortcuts', 'Meta+K');
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Search Jovie'
    );
    expect(
      document.querySelector('[data-slot="shell-tooltip-content"] kbd')
    ).toBeNull();
  });

  it('renders the compact rail trigger on the shared header icon-button box', () => {
    render(
      <HeaderActionsProvider>
        <TooltipProvider>
          <HeaderSearchSurfaceFromContext compact />
        </TooltipProvider>
      </HeaderActionsProvider>
    );
    const trigger = screen.getByRole('button', { name: 'Search Jovie' });
    for (const token of SIDEBAR_HEADER_ICON_BUTTON_CLASS.split(' ')) {
      expect(trigger).toHaveClass(token);
    }
    const glyph = trigger.querySelector('svg');
    expect(glyph).toHaveClass('size-(--app-shell-sidebar-icon-size)');
    // The compact glyph no longer takes the nav row's muted icon color.
    expect(glyph?.getAttribute('class') ?? '').not.toContain('sidebar-muted');
  });
});

describe('HeaderSearchSurfaceFromContext PlainButton', () => {
  it('renders the trigger as type=button and opens the palette on userEvent.click', async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <HeaderActionsProvider>
          <HeaderSearchSurfaceFromContext calm />
          <Probe />
        </HeaderActionsProvider>
      </TooltipProvider>
    );
    const trigger = screen.getByRole('button', {
      name: 'Search chats in Jovie',
    });
    expect(trigger).toHaveAttribute('type', 'button');
    expect(screen.getByText('Closed')).toBeInTheDocument();
    await user.click(trigger);
    expect(screen.getByText('Open')).toBeInTheDocument();
  });
});

it('opens the shared command surface from the labelled Pen search trigger', async () => {
  const user = userEvent.setup();
  render(
    <HeaderActionsProvider>
      <HeaderSearchSurfaceFromContext penRail />
      <Probe />
    </HeaderActionsProvider>
  );
  const trigger = screen.getByRole('button', { name: 'Search Jovie' });
  expect(trigger).toHaveTextContent('Search');
  await user.click(trigger);
  expect(screen.getByText('Open')).toBeVisible();
});

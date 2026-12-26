import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render as mount, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { HomeSetupComplete } from './HomeSetupComplete';
import { HOME_CATALOG_FIXTURE } from './home-catalog.fixtures';
import type { HomeCatalogState } from './useHomeCatalog';

function render(element: React.ReactElement) {
  const client = new QueryClient();
  return mount(element, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>
        <TooltipProvider>{children}</TooltipProvider>
      </QueryClientProvider>
    ),
  });
}

const catalogState = vi.hoisted(() => ({
  current: { status: 'loading' } as HomeCatalogState,
}));
vi.mock('./useHomeCatalog', () => ({
  useHomeCatalog: () => catalogState.current,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

describe('HomeSetupComplete', () => {
  it('leads with one primary action and keeps setup out of the way', async () => {
    const { container } = render(<HomeSetupComplete />);

    expect(
      screen.getByRole('heading', { level: 2, name: 'Plan Your Next Release' })
    ).toBeVisible();
    expect(container.querySelectorAll('h1')).toHaveLength(0);
    expect(screen.getByRole('link', { name: 'Start Chat' })).toHaveAttribute(
      'href',
      '/app/chat'
    );
    const completedWork = screen.getByRole('link', {
      name: 'View Completed Work',
    });
    expect(completedWork).toHaveAttribute('href', '/app?view=done');
    expect(completedWork).toHaveAttribute('data-variant', 'link');
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('says nothing about finished setup', () => {
    render(<HomeSetupComplete />);

    expect(screen.queryByText(/setup complete/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /— Complete/ })
    ).not.toBeInTheDocument();
  });

  it('reaches the primary action first from the keyboard', async () => {
    const user = userEvent.setup();
    render(<HomeSetupComplete />);

    await user.tab();
    expect(screen.getByRole('link', { name: 'Start Chat' })).toHaveFocus();
    await user.tab();
    expect(
      screen.getByRole('link', { name: 'View Completed Work' })
    ).toHaveFocus();
  });

  it('leads with the artist’s own catalog once it loads (JOV-17992)', () => {
    catalogState.current = { status: 'ready', catalog: HOME_CATALOG_FIXTURE };
    render(<HomeSetupComplete profileId='profile-1' />);

    expect(screen.getByTestId('opportunity-inbox-empty-state')).toHaveAttribute(
      'data-home-case',
      'catalog'
    );
    expect(
      screen.getByRole('heading', { level: 2, name: 'Night Ferry' })
    ).toBeVisible();
    expect(screen.queryByText('Plan Your Next Release')).toBeNull();
  });

  it('holds a quiet placeholder while the catalog loads', () => {
    catalogState.current = { status: 'loading' };
    render(<HomeSetupComplete profileId='profile-1' />);

    expect(screen.getByTestId('home-catalog-loading')).toHaveAttribute(
      'aria-busy',
      'true'
    );
    expect(screen.queryByText('Plan Your Next Release')).toBeNull();
  });

  it('asks for the next release when there is no music to lead with', () => {
    catalogState.current = { status: 'none' };
    render(<HomeSetupComplete profileId='profile-1' />);

    expect(
      screen.getByRole('heading', { level: 2, name: 'Plan Your Next Release' })
    ).toBeVisible();
  });
});

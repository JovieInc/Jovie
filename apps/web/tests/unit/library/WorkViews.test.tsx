import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { NuqsAdapter } from 'nuqs/adapters/react';
import { expect, it, vi } from 'vitest';
import { LibrarySurface } from '@/app/app/(shell)/library/LibrarySurface';
import { RightPanelProvider } from '@/contexts/RightPanelContext';
import { DesktopShell } from '@/tests/unit/sidebar-host';
import { buildAsset } from './library-surface-fixtures';

const { params, replace } = vi.hoisted(() => ({
  params: new URLSearchParams(),
  replace: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => params,
  usePathname: () => '/app/library',
}));

it('renders the declared desktop mode and keeps one view list outside the page', () => {
  render(
    <NuqsAdapter>
      <QueryClientProvider client={new QueryClient()}>
        <DesktopShell route='app/library'>
          <TooltipProvider>
            <RightPanelProvider>
              <LibrarySurface assets={[buildAsset()]} />
            </RightPanelProvider>
          </TooltipProvider>
        </DesktopShell>
      </QueryClientProvider>
    </NuqsAdapter>
  );
  const sidebar = screen.getByRole('complementary');
  const page = screen.getByRole('main');
  expect(sidebar.dataset.mode).toBe(page.dataset.expectedMode);
  const views = within(sidebar).getByRole('navigation', {
    name: 'Work views',
  });
  expect(within(views).getByRole('button', { name: 'All' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  const next = within(views).getByRole('button', { name: 'Ideas' });
  fireEvent.click(next);
  expect(replace).toHaveBeenCalledWith('/app/library?stage=idea', {
    scroll: false,
  });
  expect(next).toHaveAttribute('aria-pressed', 'true');
  expect(within(page).queryByRole('tablist')).toBeNull();
  expect(within(page).queryByRole('button', { name: 'Ideas' })).toBeNull();
  expect(
    within(views).getByRole('button', { name: /Show filters/ })
  ).toBeVisible();
  expect(within(views).getByTestId('library-filter-suggestions')).toBeVisible();
});

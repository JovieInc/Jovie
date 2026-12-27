import { TooltipProvider } from '@jovie/ui';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { peopleRailFixture } from '@/tests/fixtures/people-rail-fixtures';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { AnalyticsSidebarView } from './AnalyticsSidebar';

const props = {
  isOpen: true,
  onClose: vi.fn(),
  data: peopleRailFixture('full').analytics,
  range: '30d' as const,
  loading: false,
};
it('shows measured counts and exposes the live range actions', async () => {
  const onRangeChange = vi.fn();
  const user = userEvent.setup();
  const { container } = render(
    <TooltipProvider>
      <AnalyticsSidebarView {...props} onRangeChange={onRangeChange} />
    </TooltipProvider>
  );
  expect(screen.getByText('Last 30 days')).toBeVisible();
  expect(screen.getByText('Kite Hollow')).toBeVisible();
  expect(screen.getAllByRole('tab')).toHaveLength(4);
  await expectNoA11yViolations(container);
  await user.click(screen.getByRole('tab', { name: 'Sources' }));
  expect(screen.getByText('Direct')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'More Actions' }));
  await user.click(await screen.findByText('7 Days'));
  expect(onRangeChange).toHaveBeenCalledWith('7d');
});
it('keeps measured zeroes and omits unavailable rankings', () => {
  render(
    <TooltipProvider>
      <AnalyticsSidebarView
        {...props}
        data={peopleRailFixture('new').analytics}
      />
    </TooltipProvider>
  );
  expect(screen.getByText('0')).toBeVisible();
  expect(screen.queryByRole('tablist')).toBeNull();
});
it('offers retry after a failed load', async () => {
  const onRetry = vi.fn();
  render(
    <TooltipProvider>
      <AnalyticsSidebarView {...props} data={null} onRetry={onRetry} />
    </TooltipProvider>
  );
  await userEvent.click(screen.getByRole('button', { name: 'Try Again' }));
  expect(onRetry).toHaveBeenCalledOnce();
});
it('distinguishes an unrecognized referring site from direct traffic', () => {
  render(
    <TooltipProvider>
      <AnalyticsSidebarView
        {...props}
        activeTab='sources'
        data={{
          ...props.data,
          top_referrers: [
            { referrer: 'https://cloudglass.example.test', count: 14 },
            { referrer: '', count: 2 },
          ],
        }}
      />
    </TooltipProvider>
  );
  expect(screen.getByText('Other website')).toBeVisible();
  expect(screen.getByText('Direct')).toBeVisible();
});

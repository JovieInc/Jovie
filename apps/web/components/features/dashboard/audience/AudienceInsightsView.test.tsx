import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AudienceInsightsView } from './AudienceInsightsView';

vi.mock(
  '@/components/features/dashboard/dashboard-analytics/DashboardAnalytics',
  () => ({
    DashboardAnalytics: () => <div data-testid='dashboard-analytics' />,
  })
);

describe('AudienceInsightsView', () => {
  it('renders the insights workspace shell with analytics body', () => {
    render(<AudienceInsightsView />);
    expect(
      screen.getByTestId('audience-insights-workspace')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('tablist', { name: 'Audience Workspace' })
    ).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-analytics')).toBeInTheDocument();
  });
});

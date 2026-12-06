import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { FounderFunnelData } from '@/lib/admin/founder-funnel';

const mockGetFounderFunnelData = vi.hoisted(() => vi.fn());

vi.mock('@/lib/admin/founder-funnel', () => ({
  getFounderFunnelData: mockGetFounderFunnelData,
}));

function makeFunnelData(
  overrides: Partial<FounderFunnelData> = {}
): FounderFunnelData {
  return {
    stages: [
      {
        key: 'onboarding_chats',
        label: 'Onboarding chats',
        count: 100,
        conversionRate: null,
        description: 'Founder funnel stage',
        identifiable: false,
        drillDownHref: null,
        dropOff: null,
      },
      {
        key: 'accounts_created',
        label: 'Accounts created',
        count: 50,
        conversionRate: 0.5,
        description: 'Founder funnel stage',
        identifiable: false,
        drillDownHref: null,
        dropOff: 50,
      },
      {
        key: 'profile_claimed',
        label: 'Profile claimed',
        count: 30,
        conversionRate: 0.6,
        description: 'Founder funnel stage',
        identifiable: false,
        drillDownHref: null,
        dropOff: 20,
      },
      {
        key: 'onboarding_complete',
        label: 'Onboarding complete',
        count: 10,
        conversionRate: 0.333,
        description: 'Founder funnel stage',
        identifiable: false,
        drillDownHref: null,
        dropOff: 20,
      },
      {
        key: 'paid',
        label: 'Paid',
        count: 5,
        conversionRate: 0.5,
        description: 'Founder funnel stage',
        identifiable: false,
        drillDownHref: null,
        dropOff: 5,
      },
    ],
    timeRange: 'all',
    biggestDropOffKey: 'accounts_created',
    definitionVersion: 'founder-funnel.v2',
    errors: [],
    ...overrides,
  };
}

describe('AdminConversionFunnelSection', () => {
  it('renders 5 metric cards', async () => {
    mockGetFounderFunnelData.mockResolvedValue(makeFunnelData());

    const { AdminConversionFunnelSection } = await import(
      '@/app/app/(shell)/admin/_components/AdminConversionFunnelSection'
    );

    const result = await AdminConversionFunnelSection();
    render(result);

    expect(mockGetFounderFunnelData).toHaveBeenCalledWith('all');
    expect(screen.getByText('Onboarding chats')).toBeInTheDocument();
    expect(screen.getByText('Accounts created')).toBeInTheDocument();
    expect(screen.getByText('Profile claimed')).toBeInTheDocument();
    expect(screen.getByText('Onboarding complete')).toBeInTheDocument();
    expect(screen.getByText('Paid')).toBeInTheDocument();
  });

  it('shows "User conversion funnel" title', async () => {
    mockGetFounderFunnelData.mockResolvedValue(makeFunnelData());

    const { AdminConversionFunnelSection } = await import(
      '@/app/app/(shell)/admin/_components/AdminConversionFunnelSection'
    );

    const result = await AdminConversionFunnelSection();
    render(result);

    expect(screen.getByText('User conversion funnel')).toBeInTheDocument();
  });

  it('shows error message when funnel has errors', async () => {
    mockGetFounderFunnelData.mockResolvedValue(
      makeFunnelData({ errors: ['Funnel query: connection refused'] })
    );

    const { AdminConversionFunnelSection } = await import(
      '@/app/app/(shell)/admin/_components/AdminConversionFunnelSection'
    );

    const result = await AdminConversionFunnelSection();
    render(result);

    expect(
      screen.getByText('Funnel query: connection refused')
    ).toBeInTheDocument();
  });
});

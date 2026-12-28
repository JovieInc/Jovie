import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ENTITLEMENT_REGISTRY } from '@/lib/entitlements/registry';
import SettingsAudiencePage from './page';

const resolve = vi.hoisted(() => vi.fn());
vi.mock('@/lib/entitlements/server', () => ({
  getCurrentUserEntitlements: resolve,
}));
vi.mock('@/features/dashboard/organisms/SettingsAudienceSection', () => ({
  SettingsAudienceSection: ({ isGrowth }: { isGrowth: boolean }) => (
    <div>{isGrowth ? 'Manage verification' : 'Max required'}</div>
  ),
}));
vi.mock('@/features/dashboard/organisms/SettingsSection', () => ({
  SettingsSection: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));
vi.mock('@/features/dashboard/organisms/SettingsAdPixelsSection', () => ({
  SettingsAdPixelsSection: ({
    canAccessAdPixels,
  }: {
    canAccessAdPixels: boolean;
  }) => <div>{canAccessAdPixels ? 'Allowed' : 'Upgrade'}</div>,
}));
it.each(['trial', 'free', 'pro', 'max'] as const)(
  'uses the verified %s pixel entitlement',
  async plan => {
    resolve.mockResolvedValue({
      plan,
      hasAdvancedFeatures: plan === 'max',
      ...ENTITLEMENT_REGISTRY[plan].booleans,
      billingVerification: 'verified',
    });
    render(await SettingsAudiencePage());
    expect(
      screen.getByText(plan === 'max' ? 'Manage verification' : 'Max required')
    ).toBeInTheDocument();
    expect(
      screen.getByText(plan === 'free' ? 'Upgrade' : 'Allowed')
    ).toBeInTheDocument();
  }
);
it('never offers an upgrade while billing cannot be verified', async () => {
  resolve.mockResolvedValue({
    plan: 'free',
    billingVerification: 'unavailable',
  });
  render(await SettingsAudiencePage());
  expect(screen.getByRole('status')).toHaveTextContent('verify your plan');
  expect(screen.queryByText('Max required')).toBeNull();
  expect(screen.queryByText('Upgrade')).not.toBeInTheDocument();
});

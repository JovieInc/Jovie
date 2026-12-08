import { fireEvent, screen } from '@testing-library/react';
import type { DashboardData } from '@/app/app/(shell)/dashboard/actions/dashboard-data';

export const searchStateDashboard: DashboardData = {
  user: { id: 'user-1' },
  creatorProfiles: [],
  selectedProfile: null,
  needsOnboarding: false,
  sidebarCollapsed: false,
  hasSocialLinks: true,
  hasMusicLinks: true,
  isAdmin: true,
  tippingStats: {
    tipClicks: 0,
    qrTipClicks: 0,
    linkTipClicks: 0,
    tipsSubmitted: 0,
    totalReceivedCents: 0,
    monthReceivedCents: 0,
  },
  profileCompletion: {
    percentage: 0,
    completedCount: 0,
    totalCount: 0,
    steps: [],
    profileIsLive: false,
  },
};

export async function openSearchDialog() {
  fireEvent.click(screen.getByRole('button', { name: 'Search Jovie' }));
  await screen.findByRole('combobox', { name: 'Command Palette Search' });
}

export function closeSearchDialog() {
  fireEvent.keyDown(
    screen.getByRole('combobox', { name: 'Command Palette Search' }),
    { key: 'Escape' }
  );
}

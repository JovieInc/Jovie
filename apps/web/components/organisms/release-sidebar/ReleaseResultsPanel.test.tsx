import { render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getEntitlements } from '@/lib/entitlements/registry';
import { renderWithQueryClient } from '@/tests/utils/test-utils';
import {
  ReleaseResultsPanel,
  ReleaseResultsSummary,
} from './ReleaseResultsPanel';
import type { Release } from './types';

const gate = vi.hoisted(() =>
  vi.fn(() => ({ canAccessAdvancedAnalytics: false }))
);
vi.mock('@/lib/queries', () => ({
  usePlanGate: gate,
}));
vi.mock('@/components/molecules/UpgradeButton', () => ({
  UpgradeButton: ({ children }: { children: string }) => (
    <button type='button'>{children}</button>
  ),
}));

const release: Pick<Release, 'id' | 'providers' | 'releaseDate'> = {
  id: 'song',
  releaseDate: '2026-03-07',
  providers: [
    {
      key: 'spotify',
      label: 'Spotify',
      path: '/spotify',
      isPrimary: true,
      url: 'https://open.spotify.com',
      source: 'manual',
      updatedAt: '2026-03-07',
    },
  ],
};
const report = {
  throughDay: 2,
  complete: false,
  timeZone: 'America/New_York',
  taps: [{ provider: 'apple_music', taps: 1 }],
};

it('shows partial coverage and an untapped service without estimating visits or fans', () => {
  render(<ReleaseResultsSummary release={release} report={report} />);
  expect(
    screen.getByText('Launch through day 2 so far · America/New_York')
  ).toBeVisible();
  expect(screen.getByText('Spotify').parentElement).toHaveTextContent('0 taps');
  expect(screen.getByText('Apple Music').parentElement).toHaveTextContent(
    '1 tap'
  );
  expect(screen.getByText(/Visits and new fans/)).toBeVisible();
});

it('renders one empty message without a zero breakdown', () => {
  render(
    <ReleaseResultsSummary release={release} report={{ ...report, taps: [] }} />
  );
  expect(screen.getByText('No music service taps recorded.')).toBeVisible();
  expect(screen.queryByText('0 taps')).toBeNull();
});

it('renders only the upgrade prompt for Free without mounting the query', () => {
  gate.mockReturnValueOnce({
    canAccessAdvancedAnalytics:
      getEntitlements('free').booleans.canAccessAdvancedAnalytics,
  });
  render(<ReleaseResultsPanel release={release} />);
  expect(screen.getByRole('button', { name: /Upgrade to/ })).toBeVisible();
  expect(screen.queryByRole('definition')).toBeNull();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it('loads the launch report for Pro and shows a completed window', async () => {
  gate.mockReturnValueOnce({
    canAccessAdvancedAnalytics:
      getEntitlements('pro').booleans.canAccessAdvancedAnalytics,
  });
  const fetchReport = vi.fn(async () =>
    Response.json({ ...report, complete: true, throughDay: 7 })
  );
  vi.stubGlobal('fetch', fetchReport);
  renderWithQueryClient(<ReleaseResultsPanel release={release} />);
  expect(
    await screen.findByText('Launch through day 7 · America/New_York')
  ).toBeVisible();
  expect(fetchReport).toHaveBeenCalledWith(
    '/api/dashboard/releases/song/analytics?report=launch',
    expect.anything()
  );
});

import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  mocks,
  resetDashboardShellMocks,
} from '@/tests/fixtures/dashboard-shell-content';
import {
  dashboardData,
  essentialReady,
  shell,
} from './DashboardShellContent.test-helpers';
import { useDashboardData } from './dashboard/DashboardDataContext';

function ShellProfiles() {
  const { creatorProfiles, selectedProfile } = useDashboardData();
  return (
    <output data-testid='shell-profiles'>
      {JSON.stringify({ creatorProfiles, selectedProfile })}
    </output>
  );
}

describe('dashboard shell profile payload', () => {
  beforeEach(() => resetDashboardShellMocks(dashboardData));

  it.each(['essential', 'full'] as const)(
    'projects both profile fields before rendering the %s shell',
    async path => {
      const profile = {
        id: 'profile-1',
        displayName: 'Test Artist',
        username: 'artist',
        bandsintownApiKey: 'encrypted-key',
        claimToken: 'claim-token',
        stripeAccountId: 'acct_test',
        futureColumn: 'unreviewed data',
      };
      const data = {
        ...dashboardData,
        creatorProfiles: [profile, { ...profile, id: 'profile-2' }],
        selectedProfile: profile,
      };

      if (path === 'essential') {
        render(
          await essentialReady(Promise.resolve([data, {}]), <ShellProfiles />)
        );
      } else {
        mocks.essential.mockReturnValue(false);
        mocks.dashboard.mockResolvedValue(data);
        render(await shell('customer', <ShellProfiles />));
      }

      const payload = JSON.parse(
        screen.getByTestId('shell-profiles').textContent ?? ''
      );
      for (const projected of [
        ...payload.creatorProfiles,
        payload.selectedProfile,
      ]) {
        expect(projected).toMatchObject({
          displayName: 'Test Artist',
          username: 'artist',
        });
        for (const key of [
          'bandsintownApiKey',
          'claimToken',
          'stripeAccountId',
          'futureColumn',
        ]) {
          expect(projected).not.toHaveProperty(key);
        }
      }
      expect(
        payload.creatorProfiles.map(({ id }: { id: string }) => id)
      ).toEqual(['profile-1', 'profile-2']);
      expect(payload.selectedProfile.id).toBe('profile-1');
    }
  );
});

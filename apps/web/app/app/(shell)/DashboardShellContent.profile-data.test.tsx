import { render, screen } from '@testing-library/react';
import { isValidElement } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  mocks,
  resetDashboardShellMocks,
} from '@/tests/fixtures/dashboard-shell-content';
import { EssentialShellReady } from './DashboardShellContent';
import { dashboardData, shell } from './DashboardShellContent.test-helpers';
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

      const essential = path === 'essential';
      mocks.essential.mockReturnValue(essential);
      (essential ? mocks.shellDashboard : mocks.dashboard).mockResolvedValue(
        data
      );
      const frame = await shell('customer', <ShellProfiles />);
      if (essential) {
        if (!isValidElement<{ children: unknown }>(frame)) {
          throw new Error('Expected the streaming shell frame');
        }
        const ready = frame.props.children;
        if (
          !isValidElement<Parameters<typeof EssentialShellReady>[0]>(ready) ||
          ready.type !== EssentialShellReady
        ) {
          throw new Error('Expected an essential shell ready component');
        }
        render(await EssentialShellReady(ready.props));
      } else {
        render(frame);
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

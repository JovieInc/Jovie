import { TooltipProvider } from '@jovie/ui';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as presencePhotoSync from '@/lib/profile-surfaces/presence-photo-sync';
import type { ProfilesWorkspaceData, ProfileWorkspaceSurfaceRow } from './data';
import { PresencePhotoSyncRail } from './PresencePhotoSyncRail';

const row: ProfileWorkspaceSurfaceRow = {
  id: 'youtube',
  rowType: 'surface',
  kind: 'social',
  platform: 'youtube',
  label: 'YouTube',
  handle: '@vellumkite',
  url: 'https://youtube.com/@vellumkite',
  trackedUrl: null,
  qualificationStatus: 'qualified',
  isOfficial: true,
  monitoringState: 'active',
  rank: null,
  previousRank: null,
  lastObservedAt: '2026-07-01T00:00:00.000Z',
  identityPhoto: {
    url: 'https://cdn.example.com/platform.jpg',
    source: 'public_metadata',
    kind: 'profile',
    observedAt: '2026-07-01T00:00:00.000Z',
    freshness: 'current',
    verified: false,
  },
};

const data: ProfilesWorkspaceData = {
  profileId: 'profile-one',
  artist: {
    name: 'Vellum Kite',
    username: 'vellumkite',
    avatarUrl: 'https://images.example.test/kite.jpg',
    isPublic: true,
  },
  rows: [row],
  monitoringLimit: 5,
  monitoredCount: 1,
  qualifiedShare: 1,
  bestJovieRank: null,
  lastObservedAt: '2026-07-01T00:00:00.000Z',
  providerAvailable: true,
};

function renderRail(
  overrides: {
    readonly data?: ProfilesWorkspaceData;
    readonly row?: ProfileWorkspaceSurfaceRow;
    readonly onRefreshObservation?: () => Promise<void> | void;
  } = {}
) {
  return render(
    <TooltipProvider>
      <PresencePhotoSyncRail
        data={overrides.data ?? data}
        row={overrides.row ?? row}
        onClose={vi.fn()}
        onRefreshObservation={overrides.onRefreshObservation}
      />
    </TooltipProvider>
  );
}

afterEach(() => {
  presencePhotoSync.resetPresencePhotoSyncLedgerForTests();
  vi.restoreAllMocks();
});

describe('PresencePhotoSyncRail', () => {
  it('opens ready to Apply, records without claiming a write, and undoes in place', async () => {
    const user = userEvent.setup();
    renderRail();
    expect(screen.getByText(/Changes stay in Jovie/)).toBeVisible();
    expect(screen.getByTestId('presence-photo-sync-rail')).toHaveAttribute(
      'data-exception',
      'mismatch'
    );
    expect(screen.getByTestId('presence-photo-sync-rail')).toHaveAttribute(
      'data-write-capability',
      'unsupported'
    );
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(
      await screen.findByRole('button', { name: 'Undo' })
    ).toBeInTheDocument();
    expect(screen.getByTestId('presence-photo-sync-summary')).toHaveTextContent(
      /photo on this service hasn’t changed/
    );
    expect(screen.getByText('Saved in Jovie')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    // The footer shows a disabled Apply button while Undo is in flight.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();
    });
  });

  it('restores a recorded Apply after remount (reload persistence)', async () => {
    await presencePhotoSync.applyPresencePhotoSync({
      profileId: data.profileId,
      surfaceId: row.id,
      platform: row.platform,
      destinationLabel: 'YouTube · @vellumkite',
      proposedPhotoUrl: 'https://images.example.test/kite.jpg',
      previousPhotoUrl: 'https://cdn.example.com/platform.jpg',
      delayMs: 0,
    });
    renderRail();
    expect(screen.getByTestId('presence-photo-sync-rail')).toHaveAttribute(
      'data-phase',
      'recorded'
    );
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('resolves stale in place with Refresh before Apply', async () => {
    const user = userEvent.setup();
    const onRefreshObservation = vi.fn(async () => undefined);
    renderRail({
      row: {
        ...row,
        identityPhoto: {
          ...row.identityPhoto!,
          freshness: 'stale',
        },
      },
      onRefreshObservation,
    });
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    await user.click(screen.getByTestId('presence-photo-sync-refresh'));
    expect(onRefreshObservation).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();
  });

  it('asks for a photo in place when the canonical source is missing', () => {
    renderRail({
      data: {
        ...data,
        artist: { ...data.artist, avatarUrl: null },
      },
    });
    expect(
      screen.getByTestId('presence-photo-sync-add-photo')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
  });

  it('shows Retry after a failed Apply', async () => {
    const user = userEvent.setup();
    vi.spyOn(presencePhotoSync, 'applyPresencePhotoSync').mockResolvedValueOnce(
      {
        ok: false,
        error: 'Could not save this photo sync. Retry in place.',
        retryable: true,
      }
    );
    renderRail();
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(
      await screen.findByRole('button', { name: 'Retry' })
    ).toBeInTheDocument();
    expect(screen.getByTestId('presence-photo-sync-summary')).toHaveTextContent(
      /Retry in place/
    );
  });
});

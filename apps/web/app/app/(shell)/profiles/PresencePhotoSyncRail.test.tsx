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
  handle: '@unmarkedpavement',
  url: 'https://youtube.com/@unmarkedpavement',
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
    name: 'Unmarked Pavement',
    username: 'unmarkedpavement',
    avatarUrl: 'https://cdn.jov.ie/tim.jpg',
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
    expect(screen.getByTestId('presence-photo-sync-rail')).toHaveAttribute(
      'data-exception',
      'mismatch'
    );
    expect(screen.getByTestId('presence-photo-sync-rail')).toHaveAttribute(
      'data-write-capability',
      'unsupported'
    );
    await user.click(screen.getByTestId('presence-photo-sync-apply'));
    expect(
      await screen.findByTestId('presence-photo-sync-undo')
    ).toBeInTheDocument();
    expect(screen.getByTestId('presence-photo-sync-summary')).toHaveTextContent(
      /Destination write is unsupported/
    );
    expect(screen.getByText('Recorded · not written')).toBeInTheDocument();
    await user.click(screen.getByTestId('presence-photo-sync-undo'));
    // The footer shows a disabled Apply button while Undo is in flight.
    await waitFor(() => {
      expect(screen.getByTestId('presence-photo-sync-apply')).toBeEnabled();
    });
  });

  it('restores a recorded Apply after remount (reload persistence)', async () => {
    await presencePhotoSync.applyPresencePhotoSync({
      profileId: data.profileId,
      surfaceId: row.id,
      platform: row.platform,
      destinationLabel: 'YouTube · @unmarkedpavement',
      proposedPhotoUrl: 'https://cdn.jov.ie/tim.jpg',
      previousPhotoUrl: 'https://cdn.example.com/platform.jpg',
      delayMs: 0,
    });
    renderRail();
    expect(screen.getByTestId('presence-photo-sync-rail')).toHaveAttribute(
      'data-phase',
      'recorded'
    );
    expect(screen.getByTestId('presence-photo-sync-undo')).toBeInTheDocument();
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
    expect(screen.getByTestId('presence-photo-sync-apply')).toBeDisabled();
    await user.click(screen.getByTestId('presence-photo-sync-refresh'));
    expect(onRefreshObservation).toHaveBeenCalledOnce();
    expect(screen.getByTestId('presence-photo-sync-apply')).toBeEnabled();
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
    expect(screen.getByTestId('presence-photo-sync-apply')).toBeDisabled();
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
    await user.click(screen.getByTestId('presence-photo-sync-apply'));
    expect(
      await screen.findByTestId('presence-photo-sync-retry')
    ).toBeInTheDocument();
    expect(screen.getByTestId('presence-photo-sync-summary')).toHaveTextContent(
      /Retry in place/
    );
  });
});

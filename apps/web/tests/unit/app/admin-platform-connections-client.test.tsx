import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PlatformConnectionsClient } from '@/app/app/(shell)/admin/platform-connections/PlatformConnectionsClient';
import { setupMenuInteractions } from '@/tests/utils/menu-interactions';

const {
  mockGenerateTestPlaylist,
  mockPush,
  mockRefresh,
  mockSetCurrentAdminAsPlaylistSpotifyPublisher,
  mockUpdatePlaylistEngineSettings,
  mockUseUserSafe,
} = vi.hoisted(() => ({
  mockGenerateTestPlaylist: vi.fn(),
  mockPush: vi.fn(),
  mockRefresh: vi.fn(),
  mockSetCurrentAdminAsPlaylistSpotifyPublisher: vi.fn(),
  mockUpdatePlaylistEngineSettings: vi.fn(),
  mockUseUserSafe: vi.fn(),
}));

vi.mock('@/hooks/useClerkSafe', () => ({
  useUserSafe: mockUseUserSafe,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mockRefresh, push: mockPush }),
}));

vi.mock('@jovie/ui', async importOriginal => ({
  ...(await importOriginal<typeof import('@jovie/ui')>()),
  Badge: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
  Button: ({
    children,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type='button' {...props}>
      {children}
    </button>
  ),
  Card: ({
    children,
    className,
  }: {
    children: React.ReactElement<{ className?: string }>;
    className?: string;
  }) =>
    React.cloneElement(children, {
      className: [className, children.props.className]
        .filter(Boolean)
        .join(' '),
    }),
  ConfirmDialog: ({
    open,
    title,
    description,
    confirmLabel,
    onConfirm,
  }: {
    open: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => void;
  }) =>
    open ? (
      <div role='dialog' aria-label={title}>
        <p>{description}</p>
        <button type='button' onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    ) : null,
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input {...props} />
  ),
  Switch: ({
    checked,
    onCheckedChange,
  }: {
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
  }) => (
    <button
      type='button'
      aria-pressed={checked}
      onClick={() => onCheckedChange(!checked)}
    >
      Playlist Engine
    </button>
  ),
}));

vi.mock('@/app/app/(shell)/admin/platform-connections/actions', () => ({
  generateTestPlaylist: mockGenerateTestPlaylist,
  setCurrentAdminAsPlaylistSpotifyPublisher:
    mockSetCurrentAdminAsPlaylistSpotifyPublisher,
  updatePlaylistEngineSettings: mockUpdatePlaylistEngineSettings,
}));

const healthySpotifyStatus = {
  connected: true,
  healthy: true,
  source: 'database' as const,
  clerkUserId: 'user_1',
  accountLabel: 'Jovie',
  approvedScopes: [],
  missingScopes: [],
  updatedAt: null,
  error: null,
};

const engineSettings = {
  enabled: false,
  intervalValue: 3,
  intervalUnit: 'days' as const,
  lastGeneratedAt: null,
  nextEligibleAt: null,
};

setupMenuInteractions();
describe('PlatformConnectionsClient', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseUserSafe.mockReturnValue({ user: null });
    mockGenerateTestPlaylist.mockResolvedValue({
      success: true,
      message: 'Test playlist generated and queued for review.',
    });
    mockSetCurrentAdminAsPlaylistSpotifyPublisher.mockResolvedValue({
      success: true,
      message: 'Publisher updated.',
    });
    mockUpdatePlaylistEngineSettings.mockResolvedValue({
      success: true,
      message: 'Engine settings updated.',
    });
  });

  it('renders the disconnected Spotify state and disabled action', () => {
    render(
      <PlatformConnectionsClient
        currentTab='spotify'
        spotifyStatus={{
          ...healthySpotifyStatus,
          connected: false,
          healthy: false,
          source: 'missing',
          accountLabel: null,
          error: 'Playlist Spotify publisher is not configured.',
        }}
        engineSettings={engineSettings}
        currentUser={{
          hasSpotify: false,
          label: null,
          missingScopes: [],
        }}
      />
    );

    expect(screen.getByText('No account linked')).toBeInTheDocument();
    expect(screen.getByText('Action required')).toBeInTheDocument();
    expect(screen.getByText('Configuration Not Set')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Use This Account/i })
    ).toBeDisabled();
    expect(
      screen.getByTestId('platform-connections-spotify-surface')
    ).toHaveClass('overflow-hidden');
  });

  it('opens the generate confirmation dialog from the engine tab', async () => {
    const user = userEvent.setup();
    render(
      <PlatformConnectionsClient
        currentTab='engine'
        spotifyStatus={healthySpotifyStatus}
        engineSettings={engineSettings}
        currentUser={{
          hasSpotify: true,
          label: 'Jovie',
          missingScopes: [],
        }}
      />
    );

    expect(screen.getByText('Paused')).toBeInTheDocument();
    expect(
      screen.getByTestId('platform-connections-engine-surface')
    ).toHaveClass('overflow-hidden');
    await user.click(
      screen.getByRole('button', { name: 'Generate Test Playlist' })
    );

    expect(
      screen.getByRole('dialog', { name: 'Generate Test Playlist?' })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/It will not publish to Spotify/i)
    ).toBeInTheDocument();
  });

  it('routes a connected admin through the canonical Spotify OAuth flow', async () => {
    const user = userEvent.setup();
    mockUseUserSafe.mockReturnValue({ user: { id: 'user_1' } });

    render(
      <PlatformConnectionsClient
        currentTab='spotify'
        spotifyStatus={healthySpotifyStatus}
        engineSettings={engineSettings}
        currentUser={{
          hasSpotify: true,
          label: 'Jovie',
          missingScopes: [],
        }}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Reconnect Spotify' }));

    expect(mockPush).toHaveBeenCalledWith(
      expect.stringContaining('/api/connectors/spotify/authorize?returnTo=')
    );
    expect(mockPush).toHaveBeenCalledWith(
      expect.stringContaining(encodeURIComponent('tab=spotify'))
    );
  });

  it('selects the current admin as publisher and refreshes successful state', async () => {
    const user = userEvent.setup();

    render(
      <PlatformConnectionsClient
        currentTab='spotify'
        spotifyStatus={healthySpotifyStatus}
        engineSettings={engineSettings}
        currentUser={{
          hasSpotify: true,
          label: 'Jovie',
          missingScopes: [],
        }}
      />
    );

    await user.click(screen.getByRole('button', { name: /Use This Account/i }));

    await waitFor(() => {
      expect(
        mockSetCurrentAdminAsPlaylistSpotifyPublisher
      ).toHaveBeenCalledOnce();
      expect(mockRefresh).toHaveBeenCalledOnce();
    });
    expect(screen.getByText('Publisher updated.')).toBeInTheDocument();
  });

  it('persists edited engine settings and refreshes the successful result', async () => {
    const user = userEvent.setup();

    render(
      <PlatformConnectionsClient
        currentTab='engine'
        spotifyStatus={healthySpotifyStatus}
        engineSettings={engineSettings}
        currentUser={{
          hasSpotify: true,
          label: 'Jovie',
          missingScopes: [],
        }}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Playlist Engine' }));
    const intervalInput = screen.getByLabelText('Eligible every');
    await user.clear(intervalInput);
    await user.type(intervalInput, '5');
    await user.click(
      screen.getByRole('combobox', {
        name: 'Playlist Generation Interval Unit',
      })
    );
    await user.click(screen.getByRole('option', { name: 'weeks' }));
    await user.click(screen.getByRole('button', { name: 'Save Settings' }));

    await waitFor(() => {
      expect(mockUpdatePlaylistEngineSettings).toHaveBeenCalledWith({
        enabled: true,
        intervalValue: 5,
        intervalUnit: 'weeks',
      });
      expect(mockRefresh).toHaveBeenCalledOnce();
    });
    expect(screen.getByText('Engine settings updated.')).toBeInTheDocument();
  });

  it('runs confirmed generation and reports action failures without refreshing', async () => {
    const user = userEvent.setup();
    mockGenerateTestPlaylist.mockRejectedValueOnce(
      new Error('Playlist service unavailable.')
    );

    render(
      <PlatformConnectionsClient
        currentTab='engine'
        spotifyStatus={healthySpotifyStatus}
        engineSettings={engineSettings}
        currentUser={{
          hasSpotify: true,
          label: 'Jovie',
          missingScopes: [],
        }}
      />
    );

    await user.click(
      screen.getByRole('button', { name: 'Generate Test Playlist' })
    );
    await user.click(screen.getByRole('button', { name: 'Generate' }));

    expect(
      await screen.findByText('Playlist service unavailable.')
    ).toBeInTheDocument();
    expect(mockGenerateTestPlaylist).toHaveBeenCalledOnce();
    expect(mockRefresh).not.toHaveBeenCalled();
  });
});

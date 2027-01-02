import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PlatformConnectionsClient } from '@/app/app/(shell)/admin/platform-connections/PlatformConnectionsClient';

const {
  mockPush,
  mockRefresh,
  mockSetCurrentAdminAsPlaylistSpotifyPublisher,
  mockUseUserSafe,
} = vi.hoisted(() => ({
  mockPush: vi.fn(),
  mockRefresh: vi.fn(),
  mockSetCurrentAdminAsPlaylistSpotifyPublisher: vi.fn(),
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
}));

vi.mock('@/app/app/(shell)/admin/platform-connections/actions', () => ({
  setCurrentAdminAsPlaylistSpotifyPublisher:
    mockSetCurrentAdminAsPlaylistSpotifyPublisher,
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

describe('PlatformConnectionsClient', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseUserSafe.mockReturnValue({ user: null });
    mockSetCurrentAdminAsPlaylistSpotifyPublisher.mockResolvedValue({
      success: true,
      message: 'Publisher updated.',
    });
  });

  it('renders the disconnected Spotify state and disabled action', () => {
    render(
      <PlatformConnectionsClient
        spotifyStatus={{
          ...healthySpotifyStatus,
          connected: false,
          healthy: false,
          source: 'missing',
          accountLabel: null,
          error: 'Playlist Spotify publisher is not configured.',
        }}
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

  it('routes a connected admin through the canonical Spotify OAuth flow', async () => {
    const user = userEvent.setup();
    mockUseUserSafe.mockReturnValue({ user: { id: 'user_1' } });

    render(
      <PlatformConnectionsClient
        spotifyStatus={healthySpotifyStatus}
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
        spotifyStatus={healthySpotifyStatus}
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
});

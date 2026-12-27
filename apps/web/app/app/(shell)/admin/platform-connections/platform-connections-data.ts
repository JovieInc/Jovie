import 'server-only';

import {
  getPlaylistSpotifyStatus,
  getSpotifyConnectorAccount,
} from '@/lib/admin/platform-connections';
import { getCachedAuth } from '@/lib/auth/cached';
import { REQUIRED_PLAYLIST_SPOTIFY_SCOPES } from '@/lib/spotify/system-account';

export interface AdminPlatformConnectionsData {
  readonly spotifyStatus: Omit<
    Awaited<ReturnType<typeof getPlaylistSpotifyStatus>>,
    'updatedAt'
  > & {
    readonly updatedAt: string | null;
  };
  readonly currentUser: {
    readonly hasSpotify: boolean;
    readonly label: string | null;
    readonly missingScopes: readonly string[];
  };
}

export async function loadAdminPlatformConnectionsData(): Promise<AdminPlatformConnectionsData> {
  const { userId } = await getCachedAuth();
  const [spotifyStatus, currentSpotifyAccount] = await Promise.all([
    getPlaylistSpotifyStatus(),
    userId ? getSpotifyConnectorAccount(userId) : Promise.resolve(null),
  ]);

  const hasSpotify =
    !!currentSpotifyAccount && currentSpotifyAccount.status !== 'disabled';
  const approvedScopes = currentSpotifyAccount?.scopes ?? [];
  const missingScopes = REQUIRED_PLAYLIST_SPOTIFY_SCOPES.filter(
    scope => !approvedScopes.includes(scope)
  );

  return {
    spotifyStatus: {
      ...spotifyStatus,
      updatedAt: spotifyStatus.updatedAt?.toISOString() ?? null,
    },
    currentUser: {
      hasSpotify,
      label: hasSpotify
        ? (currentSpotifyAccount?.providerAccountId ?? null)
        : null,
      missingScopes,
    },
  };
}

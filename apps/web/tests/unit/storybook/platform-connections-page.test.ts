import { describe, expect, it, vi } from 'vitest';
import { adminActionAliases } from '@/.storybook/admin-action-aliases';
import {
  loadAdminPlatformConnectionsData as loadPreview,
  requireCurrentAdminPageAccess as previewActor,
} from '@/.storybook/platform-connections-page-mock';
import { loadAdminPlatformConnectionsData } from '@/app/app/(shell)/admin/platform-connections/platform-connections-data';
import { REQUIRED_PLAYLIST_SPOTIFY_SCOPES } from '@/lib/spotify/system-account';

const { auth, account, status } = vi.hoisted(() => ({
  auth: vi.fn(),
  account: vi.fn(),
  status: vi.fn(),
}));

vi.mock('@/lib/auth/cached', () => ({ getCachedAuth: auth }));
vi.mock('@/lib/admin/platform-connections', () => ({
  getSpotifyConnectorAccount: account,
  getPlaylistSpotifyStatus: status,
}));

describe('platform connections preview', () => {
  it('isolates the preview identity to the connections page importer', () => {
    const gate = adminActionAliases.find(
      alias => alias.find === '@/lib/admin/page-access'
    );
    const loader = adminActionAliases.find(
      alias => alias.find === './platform-connections-data'
    );
    if (!gate?.customResolver || !loader)
      throw new Error('Missing preview aliases');
    const resolve = gate.customResolver;
    const real = gate.replacement;
    expect(loader.replacement).toMatch(/platform-connections-page-mock\.ts$/);
    expect(real).toMatch(/page-access\.ts$/);
    expect(
      resolve(real, '/app/app/(shell)/admin/platform-connections/page.tsx?v=1')
    ).toBe(loader.replacement);
    expect(resolve(real, '/app/app/(shell)/admin/people/page.tsx')).toBe(real);
    expect(resolve(real)).toBe(real);
  });

  it('matches the real connection read without loading generation settings', async () => {
    const userId = await previewActor();
    const preview = await loadPreview();
    expect(preview.currentUser.hasSpotify).toBe(true);
    expect(preview.currentUser.label).toBeTruthy();
    auth.mockResolvedValueOnce({ userId });
    status.mockResolvedValueOnce({
      ...preview.spotifyStatus,
      updatedAt: new Date(preview.spotifyStatus.updatedAt),
    });
    account.mockResolvedValueOnce({
      providerAccountId: preview.currentUser.label,
      status: 'connected',
      scopes: REQUIRED_PLAYLIST_SPOTIFY_SCOPES,
    });
    await expect(loadAdminPlatformConnectionsData()).resolves.toEqual(preview);
    expect(account).toHaveBeenCalledWith(userId);
    expect(preview).not.toHaveProperty('engineSettings');
  });
});

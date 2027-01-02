import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { convertToCommonDropdownItems } from '@/components/organisms/table';
import type { ReleaseViewModel } from '@/lib/discography/types';
import { requireDspDisplayName } from '@/lib/dsp-registry';
import {
  buildReleaseActions,
  copyReleaseLink,
  type ReleaseActionCapabilities,
} from './release-actions';

describe('shared release action capabilities', () => {
  it('copies a path without importing midnight eligibility', () => {
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), 'release-actions.tsx'),
      'utf8'
    );
    expect(source).toMatch(/from '@\/lib\/library\/item-path'/);
    expect(source).toMatch(/from '@\/lib\/library\/request-release-copy'/);
    expect(source).not.toMatch(/from '@\/lib\/library\/item-link'/);
    expect(source).not.toMatch(/from '@\/lib\/library\/artist-copy'/);
  });
  it('stops a blocked copy before a share request', async () => {
    const visitorBlocker = {
      message: 'Page private. Add a cover',
      href: '/app/library',
    };
    await expect(
      copyReleaseLink({ visitorBlocker } as ReleaseViewModel)
    ).rejects.toThrow(visitorBlocker.message);
  });
  it('preserves the target, destructive intent and lock through rail conversion', () => {
    const release: ReleaseViewModel = {
      id: 'release-1',
      profileId: 'profile-1',
      title: 'Test release',
      slug: 'test-release',
      status: 'draft',
      releaseType: 'single',
      isExplicit: false,
      releaseDate: '2026-10-21',
      totalTracks: 1,
      providers: [],
      spotifyPopularity: null,
      smartLinkPath: '/r/test-release',
      previewUrl: null,
      primaryIsrc: null,
      upc: null,
    };
    const capabilities: ReleaseActionCapabilities = {
      onDelete: vi.fn(),
      onChangeStatus: vi.fn(),
      isSmartLinkLocked: vi.fn(() => true),
      getSmartLinkLockReason: vi.fn(() => 'cap' as const),
    };
    const items = convertToCommonDropdownItems(
      buildReleaseActions({
        release,
        onEdit: vi.fn(),
        onCopy: vi.fn(),
        ...capabilities,
      })
    );

    expect(capabilities.isSmartLinkLocked).toHaveBeenCalledWith(release.id);
    expect(capabilities.getSmartLinkLockReason).toHaveBeenCalledWith(
      release.id
    );
    expect(items.find(item => item.id === 'copy-smart-link')).toMatchObject({
      disabled: true,
      label: 'Smart link (Pro)',
    });

    expect(items.some(item => item.id === 'share-link')).toBe(false);

    const deletion = items.find(item => item.id === 'delete');
    expect(deletion).toMatchObject({ type: 'action', variant: 'destructive' });
    if (deletion?.type !== 'action') throw new Error('Missing delete action');
    deletion.onClick();
    expect(capabilities.onDelete).toHaveBeenCalledExactlyOnceWith(release.id);

    const status = items.find(item => item.id === 'release-status');
    if (status?.type !== 'submenu') throw new Error('Missing status submenu');
    const released = status.items.find(item => item.id === 'status-released');
    if (released?.type !== 'action') throw new Error('Missing released action');
    released.onClick();
    expect(capabilities.onChangeStatus).toHaveBeenCalledExactlyOnceWith(
      release,
      'released'
    );
  });

  it('names Open in actions from the DSP registry', () => {
    const items = buildReleaseActions({
      release: {
        ...({
          id: 'release-1',
          profileId: 'profile-1',
          title: 'Test release',
          slug: 'test-release',
          status: 'released',
          releaseType: 'single',
          isExplicit: false,
          releaseDate: '2026-10-21',
          totalTracks: 1,
          providers: [
            {
              key: 'apple_music',
              label: 'stale label',
              url: 'https://music.apple.com/album/1',
              path: '/apple',
              source: 'ingested',
              updatedAt: '2026-01-01T00:00:00.000Z',
              isPrimary: true,
            },
            {
              key: 'youtube',
              label: 'stale label',
              url: 'https://music.youtube.com/watch?v=1',
              path: '/youtube',
              source: 'ingested',
              updatedAt: '2026-01-01T00:00:00.000Z',
              isPrimary: false,
            },
          ],
          spotifyPopularity: null,
          smartLinkPath: '/r/test-release',
          previewUrl: null,
          primaryIsrc: null,
          upc: null,
        } satisfies ReleaseViewModel),
      },
      onEdit: vi.fn(),
      onCopy: vi.fn(),
    });
    const openMenu = items.find(
      item => 'id' in item && item.id === 'open-release'
    );
    if (!openMenu || !('items' in openMenu)) {
      throw new Error('Expected open submenu');
    }
    expect(openMenu.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          label: `Open in ${requireDspDisplayName('apple_music')}`,
        }),
        expect.objectContaining({
          label: `Open in ${requireDspDisplayName('youtube_music')}`,
        }),
      ])
    );
  });

  it('never offers tracking for a path with a query, even with stale public eligibility', () => {
    const items = buildReleaseActions({
      release: {
        profileId: 'profile-1',
        id: 'release-1',
        title: 'Test release',
        slug: 'test-release',
        releaseType: 'single',
        status: 'released',
        isExplicit: false,
        totalTracks: 1,
        releaseDate: '2025-01-01',
        providers: [],
        isPublicLink: true,
        smartLinkPath: '/artist/test-release?key=fixture',
      },
      onEdit: vi.fn(),
      onCopy: vi.fn(),
    });
    expect(items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'copy-smart-link' }),
      ])
    );
    expect(items).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: 'share-link' })])
    );
  });
});

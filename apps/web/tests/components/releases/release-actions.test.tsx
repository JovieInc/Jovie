import { describe, expect, it, vi } from 'vitest';
import { buildReleaseActions } from '@/features/dashboard/organisms/releases/release-actions';
import type { ReleaseViewModel } from '@/lib/discography/types';

function createRelease(
  overrides: Partial<ReleaseViewModel> = {}
): ReleaseViewModel {
  return {
    status: 'released',
    profileId: 'profile-1',
    isPublicLink: true,
    id: 'release-1',
    title: 'Skyline Dreams',
    slug: 'skyline-dreams',
    releaseType: 'single',
    isExplicit: false,
    releaseDate: '2026-06-15',
    artworkUrl: undefined,
    totalTracks: 1,
    providers: [],
    spotifyPopularity: null,
    smartLinkPath: '/smart/release-1',
    previewUrl: null,
    primaryIsrc: 'USRC17607839',
    upc: '123456789012',
    ...overrides,
  };
}

const handlers = {
  onTask: vi.fn(),
  onAskJovie: vi.fn(),
  onApprovalStatusChange: vi.fn(),
  onTogglePreview: vi.fn(),
  changeLifecycle: vi.fn(),
  changeAccess: vi.fn(),
  playingId: null,
};
describe('release menus', () => {
  it.each(['row', 'sidebar', 'overflow', 'chat'] as const)(
    'uses one list on %s and sends drafts to the selected profile',
    surface => {
      const release = createRelease({
        previewUrl: 'https://example.com/a',
        previewVerification: 'verified',
        providers: [
          {
            key: 'spotify',
            url: 'https://example.com/song',
            label: 'Spotify',
            path: '/song',
            updatedAt: '2022-01-01',
            source: 'ingested',
            isPrimary: true,
          },
        ],
      });
      const items = buildReleaseActions({ release, handlers, surface });
      expect(items.map(item => ('label' in item ? item.label : '—'))).toEqual([
        'Copy Link',
        'Share',
        'Play Preview',
        'Ask Jovie',
        'Add Task…',
        'Open In',
        'Status',
        '—',
        'Archive',
      ]);
      const ask = items[3];
      if (!('items' in ask)) throw new Error('Missing Ask submenu');
      expect(ask.items.map(i => ('label' in i ? i.label : ''))).toEqual([
        'Write a Pitch',
        'Plan Promotion',
        'Draft Posts',
        'Ask Anything',
      ]);
      for (const item of [ask.items[0], items[2], items[4], items[8]])
        if ('onClick' in item) item.onClick();
      expect(handlers.onAskJovie).toHaveBeenCalledWith(
        'Write a Pitch — @release:release-1[Skyline Dreams]',
        release.profileId
      );
      expect(handlers.onTask).toHaveBeenCalledWith(
        { title: release.title, releaseId: release.id },
        release.profileId
      );
      expect(handlers.changeLifecycle).toHaveBeenCalledWith(
        expect.objectContaining({ id: release.id }),
        'archived'
      );
      expect(handlers.onTogglePreview).toHaveBeenCalledWith(
        expect.objectContaining({ id: release.id })
      );
    }
  );
  it.each(['scheduled', 'draft'] as const)(
    'hides private countdown and external links on %s',
    status => {
      const items = buildReleaseActions({
        release: createRelease({ releaseDate: '2999-01-01', status }),
        handlers,
      });
      expect(items.map(i => ('label' in i ? i.label : '—'))).toEqual([
        'Ask Jovie',
        'Add Task…',
        'Status',
        '—',
        'Archive',
      ]);
    }
  );
  it('restores archived work instead of deleting it', () => {
    const items = buildReleaseActions({
      release: createRelease({ deletedAt: '2025-02-01' }),
      handlers,
    });
    expect(items.slice(-2)).toMatchObject([
      { type: 'separator' },
      { label: 'Restore' },
    ]);
    const item = items.at(-1);
    if (item && 'onClick' in item) item.onClick();
    expect(handlers.changeLifecycle).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'release-1' }),
      'active'
    );
  });
});

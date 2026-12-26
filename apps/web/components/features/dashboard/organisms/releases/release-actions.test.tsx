import { describe, expect, it, vi } from 'vitest';
import { convertToCommonDropdownItems } from '@/components/organisms/table';
import type { ReleaseViewModel } from '@/lib/discography/types';

import { buildReleaseActions } from './release-actions';

describe('shared release action capabilities', () => {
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
    const handlers = {
      onTask: vi.fn(),
      onAskJovie: vi.fn(),
      onApprovalStatusChange: vi.fn(),
      onTogglePreview: vi.fn(),
      changeLifecycle: vi.fn(),
      changeAccess: vi.fn(),
      playingId: null,
    };
    const items = convertToCommonDropdownItems(
      buildReleaseActions({ release, handlers, isSmartLinkLocked: () => true })
    );
    expect(items.find(i => i.id === 'copy-share-link')).toBeUndefined();
    const archive = items.find(i => i.id === 'archive');
    expect(archive).toMatchObject({ type: 'action', variant: 'destructive' });
    if (archive?.type === 'action') archive.onClick();
    expect(handlers.changeLifecycle).toHaveBeenCalledWith(
      expect.objectContaining({ id: release.id }),
      'archived'
    );
    const status = items.find(i => i.id === 'approval-status');
    if (status?.type !== 'submenu') throw new Error('Missing status');
    const approved = status.items.find(
      i => i.id === 'approval-status:approved'
    );
    if (approved?.type === 'action') approved.onClick();
    expect(handlers.onApprovalStatusChange).toHaveBeenCalledWith(
      expect.objectContaining({ id: release.id }),
      'approved'
    );
  });
  it('never offers tracking for a private or malformed link, even with stale public eligibility', () => {
    const release: ReleaseViewModel = {
      profileId: 'profile',
      id: 'record',
      title: 'Skyline',
      releaseType: 'single',
      slug: 'skyline',
      isExplicit: false,
      totalTracks: 1,
      providers: [],
      status: 'released',
      smartLinkPath: '/artist/skyline?key=fixture',
      isPublicLink: true,
    };
    const items = buildReleaseActions({ release });
    expect(JSON.stringify(items)).not.toContain('fixture');
    expect(items.some(i => 'id' in i && i.id === 'copy-share-link')).toBe(
      false
    );
  });
});

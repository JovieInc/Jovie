import { describe, expect, it, vi } from 'vitest';
import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
import {
  buildLibraryAskJovieDraft,
  buildLibraryEntityActions,
  libraryEntityActionsToContextMenuItems,
} from '@/app/app/(shell)/library/library-entity-actions';
import {
  consumePendingChatDraft,
  consumePendingChatPrompt,
  openChatWithDraft,
} from '@/lib/chat/open-chat-with-prompt';
import {
  applyCacheScope,
  resetCacheIsolationForTests,
} from '@/lib/queries/cache-isolation';

function buildAsset(
  overrides: Partial<LibraryReleaseAsset> = {}
): LibraryReleaseAsset {
  return {
    id: 'release-1',
    title: 'Take Me Over',
    artist: 'Mira Fern',
    artworkUrl: 'https://cdn.example.com/artwork.jpg',
    previewUrl: 'https://cdn.example.com/preview.mp3',
    videoUrl: 'https://cdn.example.com/canvas.mp4',
    waveformSeed: 17,
    smartLinkPath: '/mira/take-me-over',
    releaseDate: '2026-04-28T00:00:00.000Z',
    releaseType: 'single',
    status: 'released',
    approvalStatus: 'draft',
    profileVisibility: 'visible',
    lifecycleStatus: 'active',
    trackCount: 1,
    providerCount: 0,
    providers: [],
    hasLyrics: false,
    hasArtwork: true,
    hasVideoLinks: true,
    assetKinds: ['artwork', 'preview', 'video'],
    genres: [],
    spotifyPopularity: null,
    targetPlaylistCount: 0,
    isExplicit: false,
    label: null,
    upc: '198391373428',
    primaryIsrc: 'US-ABC-26-00001',
    distributor: null,
    totalDurationMs: null,
    share: {
      assetId: 'release-1',
      visibility: 'private',
      shareSlug: 'take-me-over',
      accessToken: 'token-1',
      shareUrl: 'https://jov.ie/share/release-1',
      tokenRevokedAt: null,
    },
    ...overrides,
  };
}

function buildActions(
  asset: LibraryReleaseAsset,
  overrides: Partial<Parameters<typeof buildLibraryEntityActions>[0]> = {}
) {
  return buildLibraryEntityActions({
    asset,
    profileId: 'profile-1',
    isPreviewPlaying: false,
    isApprovalSaving: false,
    onTogglePreview: vi.fn(),
    onApprovalStatusChange: vi.fn().mockResolvedValue(undefined),
    openUrl: vi.fn(),
    copyText: vi.fn(),
    ...overrides,
  });
}

describe('library entity actions', () => {
  it('prepares the existing draft transport without queuing an auto-submit prompt', () => {
    resetCacheIsolationForTests();
    applyCacheScope({
      userId: 'user-1',
      sessionId: 'session-1',
      profileId: 'profile-1',
      ready: true,
    });
    const router = { push: vi.fn() };
    const asset = buildAsset();
    const actions = buildActions(asset, {
      onAskJovie: draft => {
        openChatWithDraft(draft, router);
      },
    });
    actions
      .find(action => action.id === 'ask-jovie')
      ?.children?.find(item => item.id === 'ask:anything')
      ?.onExecute?.();
    expect(consumePendingChatPrompt()).toBeNull();
    expect(consumePendingChatDraft('profile-1')).toBe(
      buildLibraryAskJovieDraft(asset, 'profile-1')
    );
    expect(router.push).toHaveBeenCalledOnce();
    resetCacheIsolationForTests();
  });

  it('hands chat the clicked release as an entity chip, never JSON', () => {
    applyCacheScope({
      userId: 'user-1',
      sessionId: 'session-1',
      profileId: 'profile-1',
      ready: true,
    });
    const router = { push: vi.fn() };
    const asset = buildAsset({ id: 'release-9', title: 'Wheels Up' });
    const actions = buildActions(asset, {
      onAskJovie: draft => {
        openChatWithDraft(draft, router);
      },
    });
    actions
      .find(action => action.id === 'ask-jovie')
      ?.children?.find(item => item.id === 'ask:anything')
      ?.onExecute?.();
    expect(consumePendingChatDraft('profile-1')).toBe(
      '@release:release-9[Wheels Up]'
    );
    resetCacheIsolationForTests();
  });

  it('does not invoke Ask without a selected profile even if called programmatically', () => {
    const onAskJovie = vi.fn();
    const action = buildActions(buildAsset(), {
      profileId: null,
      onAskJovie,
    }).find(action => action.id === 'ask-jovie');
    expect(action).toBeUndefined();
    action?.onExecute?.();
    expect(onAskJovie).not.toHaveBeenCalled();
  });

  it('includes only supported actions for merch', () => {
    const actions = buildActions(
      buildAsset({
        itemKind: 'merch',
        previewUrl: null,
        videoUrl: null,
        primaryActionLabel: 'Open Merch',
        primaryActionHref: '/app/library?view=merch',
        share: null,
      })
    );

    expect(actions.map(action => action.id)).toEqual([
      'approval-status',

      'open-primary',
      'copy',
      'share',
    ]);
    expect(actions.find(action => action.id === 'open-primary')?.label).toBe(
      'Open Merch'
    );
  });

  it('exposes reversible release lifecycle actions with owner authority', async () => {
    const asset = buildAsset();
    const onChange = vi.fn().mockResolvedValue(undefined);
    const archive = buildActions(asset, {
      lifecycle: {
        value: 'active',
        isSaving: false,
        onChange,
      },
    }).find(action => action.id === 'archive');
    const restore = buildActions(buildAsset({ lifecycleStatus: 'archived' }), {
      lifecycle: {
        value: 'archived',
        isSaving: false,
        onChange,
      },
    }).find(action => action.id === 'restore');

    expect(archive).toMatchObject({
      label: 'Archive',
      authority: 'profile-owner',
      disabled: false,
      destructive: true,
    });
    expect(restore).toMatchObject({
      label: 'Restore',
      authority: 'profile-owner',
      disabled: false,
      destructive: false,
    });

    await archive?.onExecute?.();
    await restore?.onExecute?.();
    expect(onChange).toHaveBeenNthCalledWith(1, asset, 'archived');
    expect(onChange).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ lifecycleStatus: 'archived' }),
      'active'
    );
  });

  it('does not invent lifecycle actions for merch', () => {
    const actions = buildActions(
      buildAsset({
        itemKind: 'merch',
        previewUrl: null,
        videoUrl: null,
      })
    );

    expect(actions.some(action => action.id === 'archive')).toBe(false);
    expect(actions.some(action => action.id === 'restore')).toBe(false);
  });

  const lifecycle = {
    value: 'active' as const,
    isSaving: false,
    onChange: vi.fn(),
  };
  const capabilities = { onAskJovie: vi.fn(), onTask: vi.fn(), lifecycle };
  const labels = (asset: Partial<LibraryReleaseAsset>) =>
    libraryEntityActionsToContextMenuItems(
      buildActions(buildAsset(asset), capabilities)
    ).map(i => ('label' in i ? i.label : '—'));
  it('orders the released song menu and keeps detailed copy and access actions nested', async () => {
    const asset = buildAsset({
      approvalStatus: 'approved',
      previewVerification: 'verified',
      providerCount: 1,
      providers: [
        { key: 'spotify', label: 'Spotify', url: 'https://example.com/song' },
      ],
      lyrics: 'sky',
    });
    expect(labels(asset)).toEqual([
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
    const copyText = vi.fn(),
      openUrl = vi.fn(),
      onChange = vi.fn(),
      onTogglePreview = vi.fn();
    const items = buildActions(asset, {
      ...capabilities,
      copyText,
      openUrl,
      onTogglePreview,
      profileVisibility: { value: 'visible', isSaving: false, onChange },
    });
    const get = (id: string) => items.find(a => a.id === id);
    const share = get('share')?.children;
    expect(share?.map(x => x.label)).toEqual([
      'Smart Link',
      'Album Art',
      'Download QR Code',
      'Link Access',
      'Details',
    ]);
    const details = share?.find(x => x.label === 'Details')?.children;
    expect(details?.map(x => x.label)).toEqual([
      'Copy ISRC',
      'Copy UPC',
      'Copy Lyrics',
    ]);
    for (const item of details ?? []) await item.onExecute?.();
    expect(copyText.mock.calls.map(args => args[0])).toEqual([
      asset.primaryIsrc,
      asset.upc,
      'sky',
    ]);
    const access = share?.find(x => x.label === 'Link Access')?.children;
    expect(access?.map(x => x.label)).toEqual(['Private', 'Public']);
    await access?.[0].onExecute?.();
    expect(onChange).toHaveBeenCalledWith(asset, 'hidden');
    get('open-in')?.children?.[0].onExecute?.();
    expect(openUrl).toHaveBeenCalledWith(asset.providers[0].url);
    get('play-preview')?.onExecute?.();
    expect(onTogglePreview).toHaveBeenCalledWith(asset);
    expect(get('ask-jovie')?.children?.map(x => x.label)).toEqual([
      'Write a Pitch',
      'Plan Promotion',
      'Draft Posts',
      'Ask Anything',
    ]);
    get('add-task')?.onExecute?.();
    expect(capabilities.onTask).toHaveBeenCalledWith(
      { title: asset.title, releaseId: asset.id },
      'profile-1'
    );
  });
  it('only offers a countdown after reveal with public access', () => {
    const future = {
      releaseDate: '2999-01-01',
      approvalStatus: 'approved' as const,
      providerCount: 1,
    };
    const rest = ['Ask Jovie', 'Add Task…', 'Status', '—', 'Archive'];
    expect(labels(future)).toEqual(rest);
    const live = { ...future, revealDate: '2021-01-01' };
    expect(labels(live)).toEqual(['Copy Countdown Link', ...rest]);
    expect(labels({ ...live, status: 'draft' })).toEqual(rest);
    expect(labels({ ...live, profileVisibility: 'hidden' })).toEqual(rest);
    expect(labels({ ...live, isPublicLink: false })).toEqual(rest);
    expect(
      buildActions(buildAsset(live), capabilities)[1].children?.map(
        x => x.label
      )
    ).toEqual(['Plan Release Week', 'Write a Pitch', 'Draft Announcement']);
  });
  it.each(['audio', 'image', 'video'] as const)(
    'offers only relevant file actions for %s',
    itemKind => {
      const asset = buildAsset({
        itemKind,
        primaryActionHref: 'https://example.com/a',
        linkedReleaseId: 'linked',
        privacyStatus: 'public',
      });
      const actions = buildActions(asset, {
        ...capabilities,
        onAttach: vi.fn(),
      });
      expect(actions.map(x => x.label)).toEqual(
        itemKind === 'video'
          ? [
              'Open',
              'Copy Link',
              'Share',
              'Attach To Release…',
              'Ask Jovie',
              'Add Task…',
              'Archive',
            ]
          : [
              'Open',
              'Download',
              'Copy Link',
              'Share',
              'Attach To Release…',
              'Archive',
            ]
      );
      if (itemKind === 'video') {
        expect(actions[4].children?.map(x => x.label)).toEqual([
          'Write a Caption',
          'Title Ideas',
        ]);
        actions[5].onExecute?.();
        expect(capabilities.onTask).toHaveBeenCalledWith(
          { title: asset.title, releaseId: 'linked' },
          'profile-1'
        );
      }
    }
  );
  it('offers no public, draft or lifecycle actions for a private take', () => {
    expect(
      labels({
        id: 'take-1',
        itemKind: 'video',
        primaryActionHref: '/api/takes/sample',
      })
    ).toEqual(['Open', 'Download']);
    expect(labels({ id: 'take-1', itemKind: 'video' })).toEqual([]);
  });
  it('does not expose private metadata or unverified audio as playable', () => {
    expect(labels({ previewVerification: undefined })).not.toContain(
      'Play Preview'
    );
    expect(labels({ itemKind: 'document' })).toEqual([]);
  });
});

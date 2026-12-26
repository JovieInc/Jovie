import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { buildLibraryEntityActions } from '@/app/app/(shell)/library/library-entity-actions';
import { LibraryAssetSharePanel } from '@/components/features/library-asset-share/LibraryAssetSharePanel';
import { LibraryAssetShareUrlCell } from '@/components/features/library-asset-share/LibraryAssetShareUrlCell';
import { buildAsset } from './library-surface-fixtures';

it.each([
  ['released', {}, false],
  ['scheduled', { status: 'scheduled', releaseDate: '2999-01-01' }, true],
  ['draft', { status: 'draft' }, true],
  ['hidden', { profileVisibility: 'hidden' }, true],
  [
    'track',
    {
      smartLinkPath: '/tim/take-me-over/first-track',
      profileVisibility: 'hidden',
    },
    true,
  ],
] as const)(
  'panel, table, Share and Copy agree for a %s item',
  async (_, changes, closed) => {
    const user = userEvent.setup();
    const share = {
      assetId: 'release-1',
      shareSlug: 'old',
      shareUrl: 'https://jov.ie/p/old',
      visibility: 'private' as const,
      accessToken: 'fixture',
      tokenRevokedAt: null,
    };
    const asset = buildAsset({ share, approvalStatus: 'approved', ...changes });
    const plain = 'https://jov.ie' + asset.smartLinkPath;
    const expected = plain + (closed ? '?key=fixture' : '');
    const copyText = vi.fn();
    const actions = buildLibraryEntityActions({
      asset,
      profileId: 'profile',
      isPreviewPlaying: false,
      isApprovalSaving: false,
      onTogglePreview: vi.fn(),
      onApprovalStatusChange: vi.fn(),
      copyText,
    });
    render(
      <>
        <LibraryAssetSharePanel
          asset={asset}
          initialShare={share}
          disabled={false}
          profileId='profile'
          artistHandle='tim'
          onShareChange={vi.fn()}
        />
        <LibraryAssetShareUrlCell asset={asset} share={share} />
      </>
    );
    expect(screen.getAllByText(plain.slice(8))).toHaveLength(2);
    expect(document.body.innerHTML).not.toContain('key=fixture');
    for (const name of ['Copy link', 'Copy share URL for Take Me Over']) {
      await navigator.clipboard.writeText('');
      await user.click(screen.getByRole('button', { name }));
      expect(await navigator.clipboard.readText()).toBe(expected);
    }
    const copy = actions.find(a => a.id === 'copy-share-link');
    if ('status' in changes) {
      expect(copy).toBeUndefined();
      expect(actions.some(a => a.id === 'share')).toBe(false);
      return;
    }
    await copy?.onExecute?.();
    expect(copyText.mock.calls.map(args => args[0])).toEqual([expected]);
    if (closed) expect(JSON.stringify(actions)).not.toContain('key=fixture');
  }
);

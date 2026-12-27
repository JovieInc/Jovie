import { describe, expect, it, vi } from 'vitest';
import type { LinkRow } from './links-model';
import { buildLinksStewardshipActions } from './links-stewardship-actions';

const releaseRow: LinkRow = {
  id: 'release-1',
  title: 'Midnight City',
  type: 'Release',
  status: 'active',
  destination: 'https://open.spotify.com/album/xyz',
  clicks: 17,
  clicksLabel: '7d clicks',
  campaign: 'Fall Tour',
  utmSummary: 'qr_code / print',
  jovieUrl: 'https://jov.ie/mira/midnight-city',
  entityHref: '/app/releases/release-9',
  createdAt: '2026-11-01T00:00:00.000Z',
};

describe('buildLinksStewardshipActions', () => {
  it.each(['row', 'sidebar', 'overflow'] as const)(
    'shares the exact %s actions and preset placements',
    surface => {
      const callbacks = { onCopyLink: vi.fn(), onOpenEntity: vi.fn() };
      const items = buildLinksStewardshipActions(
        releaseRow,
        callbacks,
        surface
      );
      expect(items.map(i => ('label' in i ? i.label : ''))).toEqual([
        'Copy Link',
        'Copy Link For',
        'Download QR Code',
        'Open Page',
        'Open Release',
      ]);
      const places = items[1];
      expect(
        'items' in places &&
          places.items.map(i => ('label' in i ? i.label : ''))
      ).toEqual(['Story', 'Bio', 'Reel', 'More Places']);
      for (const item of [items[0], items[4]])
        if ('onClick' in item) item.onClick();
      expect(callbacks.onCopyLink).toHaveBeenCalledWith(releaseRow);
      expect(callbacks.onOpenEntity).toHaveBeenCalledWith(releaseRow);
    }
  );
  it('does not double-tag short links or offer an unrelated release', () => {
    const actions = buildLinksStewardshipActions(
      { ...releaseRow, type: 'Profile', id: 'source-1' },
      { onCopyLink: vi.fn(), onOpenEntity: vi.fn() }
    );
    expect(actions.map(i => ('label' in i ? i.label : ''))).toEqual([
      'Copy Link',
      'Download QR Code',
      'Open Page',
    ]);
  });
});

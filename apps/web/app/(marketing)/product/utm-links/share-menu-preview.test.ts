import { describe, expect, it, vi } from 'vitest';
import { buildShareAction } from '@/app/app/(shell)/library/library-share-action';
import { getUTMPlacementTree } from '@/lib/utm/placement-tree';
import { SHARE_MENU_LUCIDE_ICONS } from './ShareMenuShowcaseView';
import {
  getShareMenuPreview,
  SHARE_MENU_PREVIEW_ASSET,
  SHARE_MENU_PREVIEW_CHANNEL_ROWS,
} from './share-menu-preview';

describe('share menu preview on /product/utm-links', () => {
  const columns = getShareMenuPreview();
  const share = buildShareAction({
    asset: SHARE_MENU_PREVIEW_ASSET,
    copyText: vi.fn(),
  });

  it('shows the targets the app offers for the demo release', () => {
    expect(columns[0]?.label).toBe('Share');
    expect(columns[0]?.rows.map(row => row.label)).toEqual(
      share?.children?.map(action => action.label)
    );
    expect(columns[0]?.rows.map(row => row.label)).toEqual([
      'Smart Link',
      'Album Art',
      'Video',
    ]);
  });

  it('lists Copy Link then the channels in getUTMPlacementTree order', () => {
    const channels = getUTMPlacementTree().map(channel => channel.label);
    expect(columns[1]?.label).toBe('Smart Link');
    expect(columns[1]?.rows.map(row => row.label)).toEqual(
      ['Copy Link', ...channels].slice(0, SHARE_MENU_PREVIEW_CHANNEL_ROWS)
    );
    expect(
      columns[1]?.rows.every(
        row => row.label === 'Copy Link' || row.hasChildren
      )
    ).toBe(true);
  });

  it('lists every Instagram placement from getUTMPlacementTree', () => {
    const instagram = getUTMPlacementTree().find(
      channel => channel.id === 'platform:instagram'
    );
    expect(columns[2]?.label).toBe(instagram?.label);
    expect(columns[2]?.rows.map(row => row.label)).toEqual(
      instagram?.placements.map(placement => placement.label)
    );
  });

  it('opens Smart Link, then Instagram, then Story beside their rows', () => {
    expect(
      columns.map(column => column.rows.find(row => row.highlighted)?.label)
    ).toEqual(['Smart Link', 'Instagram', 'Story']);
    expect(columns.map(column => column.offsetRows)).toEqual([0, 0, 2]);
  });

  it('names every row icon, so none falls back to a stand-in', () => {
    for (const row of columns.flatMap(column => column.rows)) {
      if (row.icon.kind === 'lucide') {
        expect(SHARE_MENU_LUCIDE_ICONS, row.label).toHaveProperty(
          row.icon.name
        );
      } else {
        expect(row.icon.platform, row.label).toMatch(/^[a-z]+$/);
      }
    }
  });
});

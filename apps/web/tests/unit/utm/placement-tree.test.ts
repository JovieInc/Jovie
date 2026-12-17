import { describe, expect, it } from 'vitest';
import {
  buildPlacementUrl,
  getUTMPlacementTree,
} from '@/lib/utm/placement-tree';
import { ALL_UTM_PRESETS } from '@/lib/utm/presets';

describe('UTM placement tree', () => {
  it('places every preset exactly once, so menus never drift from presets', () => {
    const ids = getUTMPlacementTree().flatMap(channel =>
      channel.placements.map(placement => placement.id)
    );
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(
      ALL_UTM_PRESETS.map(preset => preset.id).sort()
    );
  });

  it('asks where, then which spot, platforms first', () => {
    const tree = getUTMPlacementTree();
    expect(tree.slice(0, 3).map(channel => channel.label)).toEqual([
      'TikTok',
      'Instagram',
      'YouTube',
    ]);
    const tiktok = tree.find(channel => channel.id === 'platform:tiktok');
    // Tim's own example: "on TikTok, and then on a TikTok story".
    expect(tiktok?.placements.map(placement => placement.label)).toEqual([
      'Story',
      'Bio',
      'Post',
      'Sound Campaign',
      'Ads',
    ]);
    const x = tree.find(channel => channel.id === 'platform:twitter');
    expect(x?.label).toBe('X');
    expect(x?.placements.map(placement => placement.label)).toContain('Post');
    expect(tree.at(-1)?.label).toBe('More');
  });

  it('builds a tracked link with the campaign resolved', () => {
    const story = getUTMPlacementTree()
      .find(channel => channel.id === 'platform:instagram')
      ?.placements.find(placement => placement.label === 'Story');
    expect(story).toBeDefined();
    if (!story) return;
    const url = new URL(
      buildPlacementUrl({
        url: 'https://jov.ie/tim/seaside-heights',
        placement: story,
        context: { releaseSlug: 'seaside-heights' },
      })
    );
    expect(url.searchParams.get('utm_source')).toBe('instagram');
    expect(url.searchParams.get('utm_content')).toBe('story');
    expect(url.searchParams.get('utm_campaign')).toBe('seaside-heights');
  });
});

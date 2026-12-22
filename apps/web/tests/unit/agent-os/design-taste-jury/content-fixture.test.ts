import { describe, expect, it } from 'vitest';
import { buildChangeAwareCapturePlan } from '@/lib/agent-os/design-taste-jury/change-aware';
import { contentFixture } from '@/lib/agent-os/design-taste-jury/content-fixture';
import { buildDesignTasteJuryPrompt } from '@/lib/agent-os/design-taste-jury/rubric';

describe('content stress matrix', () => {
  it('reuses the same synthetic catalog across captures', () => {
    const max = contentFixture('max');
    expect(max).toEqual(contentFixture('max'));
    expect(new Set(max.releases.map(row => row.id)).size).toBe(500);
    expect(max.releases[0]).not.toEqual(contentFixture('max', 42).releases[0]);
    expect(String(max.followers)).toHaveLength(10);
    expect(contentFixture('empty').releases).toHaveLength(0);
    const long = contentFixture('long');
    expect(long.releases).toHaveLength(1);
    expect(long.artist).toMatch(/É.*🌙.*ليلى/u);
    expect(long.bio).toHaveLength(512);
    expect(new URL(long.url).hostname).toBe('example.invalid');
    expect(long.url.length).toBeGreaterThan(2000);
    expect(String(long.followers)).toHaveLength(7);
    const missing = contentFixture('missing-media');
    expect(missing.media).toBeNull();
    expect(missing.releases[0]?.artworkUrl).toBeNull();
  });

  it('includes content states for every affected scenario without duplicating captures', () => {
    const plan = buildChangeAwareCapturePlan({
      changedFiles: ['apps/web/styles/theme.css'],
      forceAll: true,
    });
    expect(plan.capture.length).toBeGreaterThan(0);
    for (const entry of plan.capture) {
      expect(entry.contentStates).toEqual(['long', 'max', 'missing-media']);
    }
    expect(buildDesignTasteJuryPrompt(plan)).toContain(
      'long, max, missing-media'
    );
  });
});

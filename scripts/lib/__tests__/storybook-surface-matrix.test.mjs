import { describe, expect, it, vi } from 'vitest';
import {
  renderSurface,
  shardCases,
  surfaceMatrix,
} from '../../ci/storybook-surface-matrix.mjs';

const source = 'apps/web/components/Avatar.tsx';
const entries = Object.fromEntries(
  ['docs', 'compact', 'default'].map(name => {
    const id = `avatar--${name}`;
    return [
      id,
      {
        id,
        type: name === 'docs' ? 'docs' : 'story',
        importPath: './components/Avatar.stories.tsx',
      },
    ];
  })
);

describe('certified Storybook surfaces', () => {
  it('joins co-located components and screens to a single default render', () => {
    const screen = {
      id: 'web.profile',
      platform: 'web',
      sources: ['apps/web/app/profile/', source],
    };
    expect(
      surfaceMatrix(
        entries,
        [source, source],
        [screen, { ...screen, excluded: true }, { ...screen, platform: 'ios' }]
      )
    ).toEqual({
      cases: [{ id: 'avatar--default', surfaces: [source, screen.id] }],
      unbound: [],
    });
  });

  it('uses existing consumer fixtures and reports unresolved sources instead of counting docs', () => {
    const route = path =>
      path === 'app/page.tsx'
        ? '/iframe.html?id=avatar--compact&viewMode=story'
        : undefined;
    expect(
      surfaceMatrix(
        entries,
        ['missing.tsx'],
        [{ id: 'web.home', platform: 'web', sources: ['app/'] }],
        route
      )
    ).toEqual({
      cases: [{ id: 'avatar--compact', surfaces: ['web.home'] }],
      unbound: ['missing.tsx'],
    });
    expect(() =>
      surfaceMatrix(
        entries,
        [source],
        [],
        () => '/iframe.html?id=avatar--docs&viewMode=story'
      )
    ).toThrow('missing Storybook story');
  });

  it('partitions uneven inventories exactly once and rejects empty or invalid shards', () => {
    const cases = Array.from({ length: 137 }, (_, i) => i);
    const shards = Array.from({ length: 6 }, (_, i) =>
      shardCases(cases, i + 1, 6)
    );
    expect(shards.flat().sort((a, b) => a - b)).toEqual(cases);
    for (const shard of [0, 7, NaN, 1.5])
      expect(() => shardCases(cases, shard, 6)).toThrow();
    expect(() => shardCases([], 1, 6)).toThrow();
  });

  it('isolates the clock and network before navigation and propagates failed renders', async () => {
    const origin = 'http://localhost:6006';
    const page = {
      route: vi.fn(),
      routeWebSocket: vi.fn(),
      clock: { setFixedTime: vi.fn() },
      addInitScript: vi.fn(),
      goto: vi.fn(),
      waitForFunction: vi.fn(),
      evaluate: vi
        .fn()
        .mockRejectedValue(new Error('missing DashboardDataProvider')),
      close: vi.fn(),
    };
    const newPage = vi.fn().mockResolvedValue(page);
    await expect(
      renderSurface({ newPage }, origin, 'avatar--default')
    ).rejects.toThrow('missing DashboardDataProvider');
    expect(newPage).toHaveBeenCalledWith(
      expect.objectContaining({
        reducedMotion: 'reduce',
        serviceWorkers: 'block',
      })
    );
    expect(page.clock.setFixedTime).toHaveBeenCalledBefore(page.goto);
    expect(page.route).toHaveBeenCalledBefore(page.goto);
    const [matches, handle] = page.route.mock.calls[0];
    expect(matches(new URL(`${origin}/iframe.html`))).toBe(false);
    expect(matches(new URL('https://example.org/image.png'))).toBe(true);
    const abort = vi.fn();
    await handle({ abort });
    expect(abort).toHaveBeenCalledOnce();
    expect(page.close).toHaveBeenCalledOnce();
  });
});

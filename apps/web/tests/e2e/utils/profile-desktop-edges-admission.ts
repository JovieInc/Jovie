import { expect, type Page, test } from '@playwright/test';
import {
  captureStill,
  waitForSettledProfile,
  waitForSettledProfileLayout,
} from './profile-admission-layout';
import { auditPublicProfileLayout } from './public-profile-layout-invariant';
import { installPublicRouteMocks } from './public-surface-helpers';

/**
 * JOV-17937: the desktop profile is one 1200px container. The nav, the
 * identity header (portrait or banner) and the footer credit share its left
 * edge; the menu and the content columns share its right edge; no release
 * title is cut. People are circular and artwork is square (Tim,
 * 2026-12-23): the portrait is a circle, every cover a square, and a banner
 * only shows when the profile has a real wide one. jov.ie/tim on build
 * 6adba7fadf68 failed the edges: tabs at 165 over a photo at 114, right
 * items at 1057/1034.
 */
export interface ProfileDesktopEdges {
  readonly left: Record<string, number | null>;
  readonly right: Record<string, number | null>;
  readonly cutTitles: readonly string[];
  readonly hero: string | null;
  readonly portrait: {
    readonly width: number;
    readonly height: number;
    readonly radius: number;
  } | null;
  readonly banner: { readonly width: number; readonly height: number } | null;
  readonly nonSquareCovers: readonly string[];
}

export async function measureProfileDesktopEdges(
  page: Page
): Promise<ProfileDesktopEdges> {
  return page.evaluate(() => {
    const query = (selector: string) =>
      document.querySelector<HTMLElement>(selector);
    const rect = (selector: string) =>
      query(selector)?.getBoundingClientRect() ?? null;
    const surface = '[data-testid="profile-desktop-surface"]';
    const nav = rect(`${surface} nav[aria-label="Profile Navigation"]`);
    const identity = query('[data-testid="profile-desktop-identity"]');
    const header = identity?.getBoundingClientRect() ?? null;
    const credit = query(
      '[data-testid="profile-jovie-branding"]'
    )?.firstElementChild?.getBoundingClientRect();
    const menu = rect(`${surface} button[aria-label="Menu"]`);
    const columns = rect('[data-testid="profile-desktop-columns"]');

    const titles = Array.from(
      document.querySelectorAll<HTMLElement>(
        '[data-testid="profile-desktop-work"] p'
      )
    );
    const cutTitles = titles
      .filter(
        title =>
          title.scrollHeight > title.clientHeight + 1 ||
          title.scrollWidth > title.clientWidth + 1
      )
      .map(title => title.textContent ?? '');

    const portraitElement = query('[data-testid="profile-desktop-cover"]');
    const portraitBox = portraitElement?.getBoundingClientRect() ?? null;
    const bannerBox = rect('[data-testid="profile-desktop-hero-banner"]');
    const nonSquareCovers = Array.from(
      document.querySelectorAll<HTMLElement>(
        '[data-testid="profile-desktop-work"] img'
      )
    )
      .map(image => image.getBoundingClientRect())
      .filter(box => box.width > 0 && Math.abs(box.width - box.height) > 1)
      .map(box => `${box.width.toFixed(1)}x${box.height.toFixed(1)}`);

    return {
      left: {
        nav: nav?.left ?? null,
        header: header?.left ?? null,
        credit: credit?.left ?? null,
      },
      right: {
        menu: menu?.right ?? null,
        columns: columns?.right ?? null,
      },
      cutTitles,
      hero: identity?.dataset.hero ?? null,
      portrait:
        portraitElement && portraitBox
          ? {
              width: portraitBox.width,
              height: portraitBox.height,
              radius: Number.parseFloat(
                getComputedStyle(portraitElement).borderTopLeftRadius
              ),
            }
          : null,
      banner: bannerBox
        ? { width: bannerBox.width, height: bannerBox.height }
        : null,
      nonSquareCovers,
    };
  });
}

export function profileDesktopEdgeViolations(
  edges: ProfileDesktopEdges
): string[] {
  const violations: string[] = [];
  for (const [side, values] of Object.entries({
    left: edges.left,
    right: edges.right,
  })) {
    const entries = Object.entries(values);
    const missing = entries.filter(([, value]) => value === null);
    if (missing.length > 0) {
      violations.push(
        `${side} edge missing: ${missing.map(([name]) => name).join(', ')}`
      );
      continue;
    }
    const numbers = entries.map(([, value]) => value as number);
    const spread = Math.max(...numbers) - Math.min(...numbers);
    if (spread > 1) {
      violations.push(
        `${side} edges differ by ${spread.toFixed(1)}px: ${JSON.stringify(values)}`
      );
    }
  }
  if (edges.cutTitles.length > 0) {
    violations.push(`cut titles: ${edges.cutTitles.join(' | ')}`);
  }
  if (!edges.portrait) {
    violations.push('portrait missing');
  } else if (
    Math.abs(edges.portrait.width - edges.portrait.height) > 1 ||
    edges.portrait.radius < edges.portrait.width / 2 - 1
  ) {
    violations.push(
      `portrait is not a circle: ${JSON.stringify(edges.portrait)}`
    );
  }
  if (edges.hero === 'banner') {
    if (!edges.banner || edges.banner.width / edges.banner.height < 2.5) {
      violations.push(`banner is not wide: ${JSON.stringify(edges.banner)}`);
    }
  } else if (edges.banner) {
    violations.push('a banner rendered on a portrait hero');
  }
  if (edges.nonSquareCovers.length > 0) {
    violations.push(`non-square covers: ${edges.nonSquareCovers.join(', ')}`);
  }
  return violations;
}

const FIXTURE = '/renders/profile-admission?layout=public&state=claimed';

export function registerProfileDesktopEdgeTests() {
  for (const [label, query] of [
    ['full catalog', '&rail=on&titles=long'],
    ['one release', '&rail=on&releases=one&events=empty'],
    ['no releases', '&releases=none&events=empty'],
    ['banner full catalog', '&banner=wide&rail=on&titles=long'],
    ['banner one release', '&banner=wide&rail=on&releases=one&events=empty'],
    ['banner no releases', '&banner=wide&releases=none&events=empty'],
  ] as const) {
    for (const width of [1180, 1440, 1920]) {
      test(`${width}px desktop profile shares its edges (${label})`, async ({
        page,
      }, testInfo) => {
        await installPublicRouteMocks(page);
        await page.setViewportSize({ width, height: 900 });
        const response = await page.goto(`${FIXTURE}${query}`, {
          waitUntil: 'domcontentloaded',
        });
        expect(response?.status()).toBe(200);
        await waitForSettledProfileLayout(page, 'desktop');
        await waitForSettledProfile(page);
        await page.evaluate(async () => {
          await document.fonts.ready;
        });

        const edges = await measureProfileDesktopEdges(page);
        expect(edges.hero).toBe(
          label.startsWith('banner') ? 'banner' : 'portrait'
        );
        expect(
          profileDesktopEdgeViolations(edges),
          JSON.stringify(edges, null, 2)
        ).toEqual([]);
        const audit = await auditPublicProfileLayout(page);
        expect(audit.violations, JSON.stringify(audit, null, 2)).toEqual([]);
        await captureStill(
          page,
          testInfo,
          `desktop-edges-${label.replaceAll(' ', '-')}-${width}.png`
        );
      });
    }
  }

  test('deliberate red detects a squared-off portrait and a stretched cover', async ({
    page,
  }) => {
    await installPublicRouteMocks(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${FIXTURE}&rail=on`, { waitUntil: 'domcontentloaded' });
    await waitForSettledProfileLayout(page, 'desktop');
    await waitForSettledProfile(page);
    expect(
      profileDesktopEdgeViolations(await measureProfileDesktopEdges(page))
    ).toEqual([]);
    // Recreate the tall rounded-rectangle portrait and a cropped cover.
    await page.evaluate(() => {
      const portrait = document.querySelector<HTMLElement>(
        '[data-testid="profile-desktop-cover"]'
      );
      if (!portrait) throw new Error('portrait missing');
      portrait.style.borderRadius = '24px';
      portrait.style.height = '320px';
      const cover = document.querySelector<HTMLElement>(
        '[data-testid="profile-desktop-work"] img'
      );
      if (!cover) throw new Error('cover missing');
      cover.style.height = '64px';
    });
    const violations = profileDesktopEdgeViolations(
      await measureProfileDesktopEdges(page)
    );
    expect(violations.some(v => v.startsWith('portrait is not a circle'))).toBe(
      true
    );
    expect(violations.some(v => v.startsWith('non-square covers'))).toBe(true);
  });

  test('deliberate red detects a nav off the content edge and a cut title', async ({
    page,
  }) => {
    await installPublicRouteMocks(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${FIXTURE}&rail=on&titles=long`, {
      waitUntil: 'domcontentloaded',
    });
    await waitForSettledProfileLayout(page, 'desktop');
    await waitForSettledProfile(page);
    expect(
      profileDesktopEdgeViolations(await measureProfileDesktopEdges(page))
    ).toEqual([]);
    // Recreate build 6adba7fadf68: a reserved back slot pushed the tabs off
    // the photo's edge, and a nowrap title was cut mid-word.
    await page.evaluate(() => {
      const nav = document.querySelector<HTMLElement>(
        '[data-testid="profile-desktop-surface"] nav[aria-label="Profile Navigation"]'
      );
      if (!nav) throw new Error('desktop nav missing');
      nav.style.marginLeft = '51px';
      const title = document.querySelector<HTMLElement>(
        '[data-testid="profile-desktop-lead-release"] p'
      );
      if (!title) throw new Error('lead release title missing');
      title.style.whiteSpace = 'nowrap';
      title.style.maxWidth = '160px';
    });
    const violations = profileDesktopEdgeViolations(
      await measureProfileDesktopEdges(page)
    );
    expect(violations.some(v => v.startsWith('left edges differ'))).toBe(true);
    expect(violations.some(v => v.startsWith('cut titles'))).toBe(true);
  });
}

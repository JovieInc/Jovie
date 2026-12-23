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
 * photo and the footer credit share its left edge; the menu and the work
 * column share its right edge; no release title is cut; and the identity
 * column ends on the work column's last row unless the photo is already at
 * its floor (little work). jov.ie/tim on build 6adba7fadf68 failed every
 * one of these: tabs at 165 over a photo at 114, right items at 1057/1034.
 */
export interface ProfileDesktopEdges {
  readonly left: Record<string, number | null>;
  readonly right: Record<string, number | null>;
  readonly cutTitles: readonly string[];
  readonly identityBottom: number | null;
  readonly workBottom: number | null;
  readonly photoAtFloor: boolean;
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
    const photo = rect('[data-testid="profile-desktop-cover"]');
    const credit = query(
      '[data-testid="profile-jovie-branding"]'
    )?.firstElementChild?.getBoundingClientRect();
    const menu = rect(`${surface} button[aria-label="Menu"]`);
    const work = rect('[data-testid="profile-desktop-secondary-grid"]');
    const identity = rect('[data-testid="profile-desktop-identity"]');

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

    let workBottom: number | null = null;
    const workColumn = query('[data-testid="profile-desktop-secondary-grid"]');
    if (workColumn) {
      for (const child of Array.from(workColumn.children)) {
        const bottom = child.getBoundingClientRect().bottom;
        workBottom =
          workBottom === null ? bottom : Math.max(workBottom, bottom);
      }
    }
    const photoElement = query('[data-testid="profile-desktop-cover"]');
    const floor = photoElement
      ? Number.parseFloat(getComputedStyle(photoElement).minHeight)
      : Number.NaN;

    return {
      left: {
        nav: nav?.left ?? null,
        photo: photo?.left ?? null,
        credit: credit?.left ?? null,
      },
      right: {
        menu: menu?.right ?? null,
        work: work?.right ?? null,
      },
      cutTitles,
      identityBottom: identity?.bottom ?? null,
      workBottom,
      photoAtFloor:
        Boolean(photo) && Number.isFinite(floor)
          ? Math.abs((photo?.height ?? 0) - floor) <= 1
          : false,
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
  if (edges.identityBottom === null || edges.workBottom === null) {
    violations.push('identity or work column missing');
  } else if (
    Math.abs(edges.identityBottom - edges.workBottom) > 1 &&
    !edges.photoAtFloor
  ) {
    violations.push(
      `identity ends at ${edges.identityBottom.toFixed(1)}px but the last work row ends at ${edges.workBottom.toFixed(1)}px`
    );
  }
  return violations;
}

const FIXTURE = '/renders/profile-admission?layout=public&state=claimed';

export function registerProfileDesktopEdgeTests() {
  for (const [label, query] of [
    ['full catalog', '&rail=on&titles=long'],
    ['one release', '&rail=on&releases=one&events=empty'],
    ['no releases', '&releases=none&events=empty'],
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

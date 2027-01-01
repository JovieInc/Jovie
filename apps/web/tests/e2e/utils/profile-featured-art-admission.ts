import { expect, type Page, test } from '@playwright/test';
import { waitForSettledProfileLayout } from './profile-admission-layout';
import {
  auditProfileHomeOrder,
  readProfileHomeGeometry,
} from './profile-home-order-audit';
import { installPublicRouteMocks } from './public-surface-helpers';

export const DEMO_FEATURED_PROFILE =
  '/renders/profile-admission?layout=public&state=claimed&artist=demo&rail=on';

export async function openFeaturedProfile(
  page: Page,
  viewport: { width: number; height: number },
  query = '',
  { blockImages = false } = {}
) {
  await installPublicRouteMocks(page);
  if (blockImages) {
    await page.route(/\/_next\/image|\.(png|jpe?g|webp|avif)(\?|$)/, route =>
      route.abort()
    );
  }
  await page.setViewportSize(viewport);
  await page.goto(`${DEMO_FEATURED_PROFILE}${query}`, {
    waitUntil: 'domcontentloaded',
  });
  await waitForSettledProfileLayout(page, 'compact');
}

export function registerProfileFeaturedArtAdmissionTests() {
  for (const width of [390, 320]) {
    test(`menu stays in the last glass slot at ${width}px through scroll reversal`, async ({
      page,
    }) => {
      await openFeaturedProfile(
        page,
        { width, height: 844 },
        '&releases=forty'
      );
      const tabs = page.locator('.profile-tabs');
      const nav = tabs.getByRole('navigation');
      await expect(nav.getByRole('button')).toHaveCount(4);
      await expect(
        page
          .getByTestId('profile-top-chrome')
          .getByRole('button', { name: /Menu|Share/ })
      ).toHaveCount(0);
      const menu = tabs.getByRole('button', { name: 'Menu' });
      await expect(menu).toBeVisible();
      await expect(nav.getByRole('button', { name: 'Menu' })).toHaveCount(0);
      expect(await tabs.boundingBox()).toEqual({
        x: 20,
        y: width === 390 ? 204 : 180,
        width: width - 40,
        height: 48,
      });
      const checkSlots = async (left: number, right: number) => {
        const slots = await tabs.locator('button').all();
        expect(slots).toHaveLength(5);
        const size = (right - left) / 5;
        for (const [index, slot] of slots.entries()) {
          const box = await slot.boundingBox();
          expect(box?.width).toBeCloseTo(size, 1);
          expect(box?.x).toBeCloseTo(left + index * size, 1);
          expect(box?.height).toBeGreaterThanOrEqual(44);
        }
      };
      await checkSlots(24, width - 24);
      const scroll = page.getByTestId('profile-content-scroll');
      for (const top of [350, 110, 1]) {
        await scroll.evaluate((el, y) => {
          el.scrollTop = y;
        }, top);
        await expect(tabs).toHaveCSS('height', '56px');
        await expect
          .poll(() => tabs.boundingBox())
          .toEqual({ x: 0, y: 0, width, height: 56 });
        await checkSlots(62, width - 8);
      }
      const portrait = page.getByRole('button', { name: /Back to top,/ });
      expect(await portrait.boundingBox()).toMatchObject({
        width: 44,
        height: 44,
      });
      await portrait.click();
      await expect.poll(() => scroll.evaluate(el => el.scrollTop)).toBe(0);
      await expect(tabs).toHaveCSS('height', '48px');
    });
  }

  test('bright cover keeps words off the picture', async ({ page }) => {
    await openFeaturedProfile(
      page,
      { width: 390, height: 844 },
      '&cover=bright'
    );
    const cover = page.getByTestId('profile-featured-shelf-cover');
    await expect(cover).toBeVisible();
    await expect(cover.getByText('Night Ferry')).toHaveCount(0);
    await expect(page.getByTestId('profile-featured-shelf-title')).toHaveText(
      'Night Ferry'
    );
  });

  test('a single social account stays beside Get Alerts at 390px', async ({
    page,
  }) => {
    await openFeaturedProfile(page, { width: 390, height: 844 });
    const links = page
      .getByTestId('profile-identity-social-row')
      .getByRole('link');
    await expect(links).toHaveCount(2);
    const first = links.first().locator('svg');
    expect(await first.boundingBox()).toMatchObject({ x: 306, width: 20 });
    expect(await links.last().locator('svg').boundingBox()).toMatchObject({
      x: 350,
    });
    await links.last().evaluate(link => link.remove());
    await expect(links).toHaveCount(1);
    expect(await first.boundingBox()).toMatchObject({ x: 306, width: 20 });
    expect(await links.first().boundingBox()).toMatchObject({
      width: 44,
      height: 44,
    });
  });

  test('the public portrait steps from 120px to 80px at the tablet breakpoint', async ({
    page,
  }) => {
    await openFeaturedProfile(page, { width: 767, height: 900 });
    const portrait = page.getByTestId('profile-identity-portrait');
    await expect(portrait).toHaveCSS('width', '120px');
    await expect(portrait).toHaveCSS('height', '120px');
    await page.setViewportSize({ width: 768, height: 900 });
    await expect(portrait).toHaveCSS('width', '80px');
    await expect(portrait).toHaveCSS('height', '80px');
  });

  for (const [state, width] of [
    ['claimed', 412],
    ['unclaimed-direct', 412],
    ['claimed', 320],
    ['claimed', 390],
  ] as const) {
    test(`claim link keeps its server geometry through hydration (${state}, ${width})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 823 });
      await page.emulateMedia({ colorScheme: 'dark' });
      await installPublicRouteMocks(page);
      await page.addInitScript(() => {
        const observer = new PerformanceObserver(list => {
          for (const entry of list.getEntries()) {
            const shift = entry as PerformanceEntry & {
              hadRecentInput: boolean;
              value: number;
            };
            if (!shift.hadRecentInput) {
              const root = document.documentElement;
              root.dataset.claimCls = String(
                Number(root.dataset.claimCls ?? 0) + shift.value
              );
            }
          }
        });
        observer.observe({ type: 'layout-shift', buffered: true });
      });
      const scripts = Promise.withResolvers<void>();
      let held = 0;
      await page.route('**/_next/static/**/*.js*', async route => {
        held++;
        await scripts.promise;
        await route.fallback();
      });
      const shell = page.getByTestId('profile-compact-shell');
      const boxes = () =>
        page.evaluate(() =>
          Object.fromEntries(
            [
              'profile-identity-portrait',
              'profile-identity-actions',
              'profile-tab-bar',
              'profile-bottom-nav',
              'profile-featured-shelf-cover',
            ].map(id => {
              const element = document.querySelector(`[data-testid="${id}"]`);
              if (!element) throw new Error(`Missing ${id}`);
              const { x, y, width, height } = element.getBoundingClientRect();
              return [id, { x, y, width, height }];
            })
          )
        );
      const server = await (async () => {
        try {
          await page.goto(
            `${DEMO_FEATURED_PROFILE.replace('state=claimed', `state=${state}`)}&claim=1`,
            {
              waitUntil: 'commit',
            }
          );
          await expect(
            page.getByTestId('profile-featured-shelf-cover')
          ).toBeVisible();
          await expect
            .poll(() => page.evaluate(() => document.fonts.status))
            .toBe('loaded');
          await expect(shell).not.toHaveAttribute(
            'data-interactive-ready',
            'true'
          );
          expect(held).toBeGreaterThan(0);
          return await boxes();
        } finally {
          scripts.resolve();
        }
      })();

      await waitForSettledProfileLayout(page, 'compact');
      if (state === 'unclaimed-direct') {
        await expect(shell.getByTestId('claim-banner-cta')).toBeVisible();
      }
      const hydrated = await boxes();
      const cls = await page.evaluate(() =>
        Number(document.documentElement.dataset.claimCls ?? 0)
      );
      await test.info().attach('claim geometry', {
        body: JSON.stringify({ server, hydrated, cls }),
        contentType: 'application/json',
      });
      expect.soft(cls).toBe(0);
      expect(hydrated).toEqual(server);
    });
  }
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 375, height: 812 },
    { width: 390, height: 844 },
    { width: 430, height: 932 },
  ]) {
    test(`featured shelf sits under the tabs at ${viewport.width}x${viewport.height} (JOV-17949)`, async ({
      page,
    }) => {
      await openFeaturedProfile(page, viewport);
      const geometry = await readProfileHomeGeometry(page);
      expect(auditProfileHomeOrder(geometry)).toEqual([]);
      if (!geometry.card || !geometry.art) {
        throw new Error(`featured shelf missing: ${JSON.stringify(geometry)}`);
      }
      const row = await page.locator('.profile-song-row').first().boundingBox();
      expect(row?.x).toBeCloseTo(20, 1);
      expect(row?.width).toBeCloseTo(viewport.width - 40, 1);
      expect(row?.height).toBe(58);
      expect(row && row.y - geometry.card.bottom).toBeCloseTo(20, 0);
      const size =
        viewport.width < 360 ? 96 : Math.min(120, viewport.width - 260);
      const column = size === 96 ? 132 : size + 40;
      const portrait = await page
        .getByTestId('profile-identity-portrait')
        .boundingBox();
      expect(portrait).toMatchObject({
        y: 56,
        width: size,
        height: size,
      });
      expect(portrait?.x).toBeCloseTo(20, 1);
      expect(portrait?.x).toBeCloseTo(geometry.art.left, 1);
      expect(geometry.art.right - geometry.art.left).toBe(size);
      for (const id of [
        'profile-identity-link',
        'profile-identity-handle',
        'profile-identity-get-updates',
        'profile-featured-shelf-title',
        'profile-featured-shelf-meta',
        'profile-featured-shelf-listen',
      ]) {
        const box = await page.getByTestId(id).boundingBox();
        expect(Math.abs((box?.x ?? 0) - column), id).toBeLessThanOrEqual(1);
      }
      const social = page
        .getByTestId('profile-identity-social-row')
        .locator('a:visible');
      await expect(social).toHaveCount(size === 96 ? 1 : 2);
      const last = await social.last().locator('svg').boundingBox();
      expect(last && last.x + last.width).toBeCloseTo(viewport.width - 20, 1);
      expect(geometry.tabs?.top).toBe(56 + size + 28);
      expect(geometry.art.top).toBe((geometry.tabs?.bottom ?? 0) + 28);
      expect(
        geometry.action && geometry.action.right - geometry.action.left
      ).toBe(124);
      await expect(page.getByText('Featured', { exact: true })).toHaveCount(0);
      await expect(page.getByTestId('profile-pac')).toHaveCount(0);
    });
  }

  test('deliberate red: a 104px cover breaks the 120px shelf', async ({
    page,
  }) => {
    await openFeaturedProfile(page, { width: 390, height: 844 });
    await page.addStyleTag({
      content: `[data-testid="profile-featured-shelf-cover"] { width: 104px !important; height: 104px !important; }`,
    });
    await page.evaluate(
      () =>
        new Promise<void>(resolve =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        )
    );
    const codes = auditProfileHomeOrder(
      await readProfileHomeGeometry(page)
    ).map(violation => violation.code);
    expect(codes).toContain('shelf_cover_size');
  });
}

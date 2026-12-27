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
  test('the public portrait steps from 96px to 80px at the tablet breakpoint', async ({
    page,
  }) => {
    await openFeaturedProfile(page, { width: 767, height: 900 });
    const portrait = page.getByTestId('profile-identity-portrait');
    await expect(portrait).toHaveCSS('width', '96px');
    await expect(portrait).toHaveCSS('height', '96px');
    await page.setViewportSize({ width: 768, height: 900 });
    await expect(portrait).toHaveCSS('width', '80px');
    await expect(portrait).toHaveCSS('height', '80px');
  });

  for (const state of ['claimed', 'unclaimed-direct']) {
    test(`claim link keeps its server geometry through hydration (${state})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 412, height: 823 });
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
      expect(row && row.y - geometry.card.bottom).toBeLessThanOrEqual(24);
      expect(geometry.art.right - geometry.art.left).toBe(148);
      await expect(page.getByText('Featured', { exact: true })).toHaveCount(0);
      await expect(page.getByTestId('profile-pac')).toHaveCount(0);
    });
  }

  test('deliberate red: a 104px cover breaks the 148px shelf', async ({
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

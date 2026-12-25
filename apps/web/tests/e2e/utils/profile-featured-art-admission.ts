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

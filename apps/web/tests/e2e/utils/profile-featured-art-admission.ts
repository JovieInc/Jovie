import { expect, type Page, test } from '@playwright/test';
import { waitForSettledProfileLayout } from './profile-admission-layout';
import {
  auditProfileHomeOrder,
  readProfileHomeGeometry,
} from './profile-home-order-audit';
import { installPublicRouteMocks } from './public-surface-helpers';

async function openFeaturedProfile(
  page: Page,
  viewport: { width: number; height: number }
) {
  await installPublicRouteMocks(page);
  await page.setViewportSize(viewport);
  await page.goto('/renders/profile-admission?layout=public&state=claimed', {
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
    test(`featured card leads with a full-width cover under the tabs at ${viewport.width}x${viewport.height} (JOV-17936)`, async ({
      page,
    }) => {
      await openFeaturedProfile(page, viewport);
      const geometry = await readProfileHomeGeometry(page);
      expect(auditProfileHomeOrder(geometry)).toEqual([]);
      if (!geometry.card || !geometry.art) {
        throw new Error(`featured card missing: ${JSON.stringify(geometry)}`);
      }
      // Media size scales with the card: the cover spans the card's content
      // box (16px padding each side), never a 104px stamp.
      expect(geometry.art.right - geometry.art.left).toBe(
        geometry.card.right - geometry.card.left - 32
      );
    });
  }

  test('deliberate red: a centred 104px cover breaks the shared left edge', async ({
    page,
  }) => {
    await openFeaturedProfile(page, { width: 390, height: 844 });
    await page.addStyleTag({
      content: `[data-testid="profile-pac"] [data-slot="media"] { display: flex; justify-content: center; }
        [data-testid="profile-pac-featured-art"] { width: 104px !important; }`,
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
    expect(codes).toContain('card_edges_misaligned');
  });
}

import { expect, type Page, test } from '@playwright/test';
import { waitForSettledProfileLayout } from './profile-admission-layout';
import { installPublicRouteMocks } from './public-surface-helpers';

// Pen D14lo6: the featured mode card reserves 20rem and shows 104px art.
// It compacts (art 48px) only when the home region is shorter than that.
const RESERVED_CARD_PX = 320;
const FULL_ART_PX = 104;
const COMPACT_ART_PX = 48;

type FeaturedGeometry = {
  readonly art: number;
  readonly card: number;
  readonly cardBottom: number;
  readonly dockTop: number | null;
};

async function readFeaturedGeometry(page: Page): Promise<FeaturedGeometry> {
  return page.evaluate(() => {
    const art = document.querySelector(
      '[data-testid="profile-pac-featured-art"]'
    );
    const card = document.querySelector(
      '[data-testid="profile-home-rail"] > [data-presentation="featured"]'
    );
    const dock = document.querySelector('.profile-floating-tab-bar');
    if (!art || !card) throw new Error('featured card or art missing');
    const cardRect = card.getBoundingClientRect();
    return {
      art: Math.round(art.getBoundingClientRect().width),
      card: Math.round(cardRect.height),
      cardBottom: Math.round(cardRect.bottom),
      dockTop: dock ? Math.round(dock.getBoundingClientRect().top) : null,
    };
  });
}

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
    { width: 390, height: 844 },
    { width: 430, height: 932 },
  ]) {
    test(`featured card keeps its reserved height and full art at ${viewport.width}x${viewport.height}`, async ({
      page,
    }) => {
      await openFeaturedProfile(page, viewport);
      const geometry = await readFeaturedGeometry(page);
      expect(geometry.card, JSON.stringify(geometry)).toBe(RESERVED_CARD_PX);
      expect(geometry.art, JSON.stringify(geometry)).toBe(FULL_ART_PX);
    });
  }

  test('featured card compacts only when the home region is short, and clears the dock', async ({
    page,
  }) => {
    await openFeaturedProfile(page, { width: 375, height: 560 });
    const geometry = await readFeaturedGeometry(page);
    expect(geometry.card, JSON.stringify(geometry)).toBeLessThan(
      RESERVED_CARD_PX
    );
    expect(geometry.art, JSON.stringify(geometry)).toBe(COMPACT_ART_PX);
    if (geometry.dockTop !== null) {
      expect(geometry.cardBottom).toBeLessThanOrEqual(geometry.dockTop);
    }
  });

  test('deliberate red: a content-sized rail collapses the featured art', async ({
    page,
  }) => {
    await openFeaturedProfile(page, { width: 390, height: 844 });
    // The pre-fix layout: the rail sized to content, so the card's 100%
    // height never resolved and it fell to its 13rem floor.
    await page.addStyleTag({
      content:
        '[data-testid="profile-home-rail"] { flex: 0 1 auto !important; }',
    });
    await page.evaluate(
      () =>
        new Promise<void>(resolve =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        )
    );
    const geometry = await readFeaturedGeometry(page);
    expect(geometry.art, JSON.stringify(geometry)).toBe(COMPACT_ART_PX);
  });
}

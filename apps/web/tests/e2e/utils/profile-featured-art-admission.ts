import { expect, type Page, test } from '@playwright/test';
import { waitForSettledProfileLayout } from './profile-admission-layout';
import { installPublicRouteMocks } from './public-surface-helpers';

// JOV-17936: the featured card sizes to its content and leads with a square
// cover spanning the card's content box (16px padding each side). The cover
// box is reserved by its aspect ratio, so it holds its space before the image
// loads. The card scrolls inside the content region, which ends above the
// dock, so at any height the card can be scrolled fully clear of the dock.
const CARD_INSET_PX = 32;

type FeaturedGeometry = {
  readonly artWidth: number;
  readonly artHeight: number;
  readonly cardWidth: number;
  readonly cardBottom: number;
  readonly scrollBottom: number;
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
    const scroll = document.querySelector(
      '[data-testid="profile-content-scroll"]'
    );
    const dock = document.querySelector('.profile-floating-tab-bar');
    if (!art || !card || !scroll) {
      throw new Error('featured card, art or content scroll missing');
    }
    const artRect = art.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    return {
      artWidth: Math.round(artRect.width),
      artHeight: Math.round(artRect.height),
      cardWidth: Math.round(cardRect.width),
      cardBottom: Math.round(cardRect.bottom),
      scrollBottom: Math.round(scroll.getBoundingClientRect().bottom),
      dockTop: dock ? Math.round(dock.getBoundingClientRect().top) : null,
    };
  });
}

async function openFeaturedProfile(
  page: Page,
  viewport: { width: number; height: number },
  { blockImages = false } = {}
) {
  await installPublicRouteMocks(page);
  if (blockImages) {
    await page.route(/\/_next\/image|\.(png|jpe?g|webp|avif)(\?|$)/, route =>
      route.abort()
    );
  }
  await page.setViewportSize(viewport);
  await page.goto('/renders/profile-admission?layout=public&state=claimed', {
    waitUntil: 'domcontentloaded',
  });
  await waitForSettledProfileLayout(page, 'compact');
}

async function nextFrame(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      )
  );
}

export function registerProfileFeaturedArtAdmissionTests() {
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
    { width: 430, height: 932 },
  ]) {
    test(`featured card reserves a full-width square cover before it loads at ${viewport.width}x${viewport.height}`, async ({
      page,
    }) => {
      await openFeaturedProfile(page, viewport, { blockImages: true });
      const geometry = await readFeaturedGeometry(page);
      const detail = JSON.stringify(geometry);
      expect(geometry.artWidth, detail).toBe(
        geometry.cardWidth - CARD_INSET_PX
      );
      expect(geometry.artHeight, detail).toBe(geometry.artWidth);
    });
  }

  test('featured card scrolls fully clear of the dock on a short screen', async ({
    page,
  }) => {
    await openFeaturedProfile(page, { width: 375, height: 560 });
    const atRest = await readFeaturedGeometry(page);
    if (atRest.dockTop !== null) {
      // The content region (and so the card) is clipped above the dock.
      expect(atRest.scrollBottom, JSON.stringify(atRest)).toBeLessThanOrEqual(
        atRest.dockTop
      );
    }
    await page
      .getByTestId('profile-content-scroll')
      .evaluate(element => element.scrollTo({ top: element.scrollHeight }));
    await nextFrame(page);
    const scrolled = await readFeaturedGeometry(page);
    expect(scrolled.cardBottom, JSON.stringify(scrolled)).toBeLessThanOrEqual(
      scrolled.dockTop ?? scrolled.scrollBottom
    );
  });

  test('deliberate red: a cover without its aspect ratio loses its reserved space', async ({
    page,
  }) => {
    await openFeaturedProfile(
      page,
      { width: 390, height: 844 },
      {
        blockImages: true,
      }
    );
    await page.addStyleTag({
      content:
        '[data-testid="profile-pac-featured-art"] { aspect-ratio: auto !important; }',
    });
    await nextFrame(page);
    const geometry = await readFeaturedGeometry(page);
    expect(geometry.artHeight, JSON.stringify(geometry)).toBeLessThan(
      geometry.artWidth
    );
  });
}

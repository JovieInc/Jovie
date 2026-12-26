import { expect, test } from '@playwright/test';
import { waitForSettledProfileLayout } from './profile-admission-layout';
import {
  DEMO_FEATURED_PROFILE,
  openFeaturedProfile,
} from './profile-featured-art-admission';
import { installPublicRouteMocks } from './public-surface-helpers';

export function registerProfileFeaturedShelfCaseTests() {
  test('phone identity has filled controls and a dimmed portrait behind the name', async ({
    page,
  }) => {
    await openFeaturedProfile(page, { width: 390, height: 844 });
    const header = page.getByTestId('profile-identity-header');
    await expect
      .poll(
        async () =>
          (await header.getByTestId('profile-identity-portrait').boundingBox())
            ?.y
      )
      .toBe(56);
    await expect(page.getByTestId('profile-cover-accent-line')).toBeHidden();
    await expect(header.locator('.profile-glass-pill')).toHaveCSS(
      'height',
      '40px'
    );
    await expect(header.getByRole('button', { name: 'Get Updates' })).toHaveCSS(
      'height',
      '44px'
    );
    const social = header
      .getByTestId('profile-identity-social-row')
      .getByRole('link');
    await expect(social).toHaveCount(2);
    const faces = await social.evaluateAll(links =>
      links.map(link => {
        const box = link.getBoundingClientRect();
        const inset = Number.parseFloat(getComputedStyle(link).borderLeftWidth);
        return {
          left: box.left + inset,
          right: box.right - inset,
          size: box.width - 2 * inset,
          y: box.y,
        };
      })
    );
    expect(faces.map(face => face.size)).toEqual([40, 40]);
    expect(faces[1].left - faces[0].right).toBe(12);
    expect(faces[0].y).toBe(faces[1].y);
    const pill = await header.locator('.profile-glass-pill').boundingBox();
    expect(pill?.x).toBe(20);
    expect(faces[1].right).toBe(370);
    expect(faces[0].left - (pill?.x ?? 0) - (pill?.width ?? 0)).toBe(12);
    await expect(social.first().locator('svg')).toHaveCSS('width', '16px');
    await expect(header.getByTestId('profile-identity-link')).toHaveCSS(
      'font-size',
      '28px'
    );
    await expect(header.getByTestId('profile-identity-portrait')).toHaveCSS(
      'width',
      '96px'
    );
    const cover = page.getByTestId('profile-featured-shelf-cover');
    expect((await cover.boundingBox())?.y).toBe(382);
    const strip = page.getByTestId('profile-tab-bar');
    const compact = page.getByTestId('profile-compact-artist');
    await expect(compact).toHaveCSS('opacity', '0');
    await strip.getByRole('button', { name: 'Music', exact: true }).click();
    await expect(strip).toHaveAttribute('data-stuck', 'true');
    await expect
      .poll(async () => {
        const bar = await strip.boundingBox();
        const box = await cover.boundingBox();
        return bar && box ? box.y - bar.y - bar.height : null;
      })
      .toBe(16);
    await expect(compact).toHaveCSS('opacity', '1');
    await expect(compact).toHaveCSS('font-size', '16px');
    await expect(compact).toHaveCSS('font-weight', '600');
    await expect(compact).toHaveText(
      await header.getByTestId('profile-identity-link').innerText()
    );
    await expect(compact.locator('img')).toHaveCSS('width', '32px');
    expect(await strip.evaluate(el => el.getBoundingClientRect().bottom)).toBe(
      100
    );
    const photo = header.locator('.profile-phone-backdrop > div');
    await expect(photo).toHaveCSS('filter', 'blur(32px)');
    await expect(photo).toHaveCSS('opacity', '0.62');
    await expect(cover).toHaveCSS('box-shadow', 'none');
    await expect(
      page.locator('.profile-featured-shelf-listen').first()
    ).toHaveCSS('background-color', 'rgb(242, 242, 243)');
    const icon = strip.locator('.profile-tab-strip__icon').first();
    expect(
      await icon.evaluate(
        el => el.getBoundingClientRect().y + el.clientHeight / 2
      )
    ).toBe(70);
    // The spring scales the underline vertically until its velocity reaches zero.
    const lens = strip.locator('.profile-tab-strip__lens');
    await expect.poll(async () => (await lens.boundingBox())?.y).toBe(88);
    await expect(header.getByTestId('profile-identity-link')).toHaveCSS(
      'color',
      'rgb(255, 255, 255)'
    );
    await page.setViewportSize({ width: 1440, height: 960 });
    await expect(page.locator('.profile-phone-backdrop')).toHaveCount(0);
    await expect(page.getByTestId('profile-cover-accent-line')).toBeVisible();
  });

  test('desktop Music uses the available height for Listen on', async ({
    page,
  }) => {
    await installPublicRouteMocks(page);
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto(DEMO_FEATURED_PROFILE, { waitUntil: 'domcontentloaded' });
    await waitForSettledProfileLayout(page, 'desktop');
    await page
      .getByTestId('profile-desktop-work')
      .getByText('View all', { exact: true })
      .click();
    const services = page.getByTestId('profile-listen-desktop-services');
    await expect(services).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 1440, height: 700 });
    await services.scrollIntoViewIfNeeded();
    await expect(services).toBeInViewport({ ratio: 1 });
  });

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

  test('a long song-row title wraps to two lines and is never cut off', async ({
    page,
  }) => {
    await openFeaturedProfile(
      page,
      { width: 390, height: 844 },
      '&titles=long'
    );
    const rowTitle = page
      .getByTestId('profile-tab-pane-listen')
      .locator('.profile-song-row-title')
      .first();
    await expect(rowTitle).toBeVisible();
    await expect(rowTitle).toHaveCSS('font-weight', '400');
    await expect(rowTitle).not.toHaveCSS('text-overflow', 'ellipsis');
    const lines = await rowTitle.evaluate(element => {
      const style = getComputedStyle(element);
      const lineHeight = Number.parseFloat(style.lineHeight);
      return Math.round(element.getBoundingClientRect().height / lineHeight);
    });
    expect(lines).toBeGreaterThanOrEqual(1);
    expect(lines).toBeLessThanOrEqual(2);
  });

  test('long title wraps at 19px without moving the cover or Listen', async ({
    page,
  }) => {
    await openFeaturedProfile(page, { width: 390, height: 844 });
    const coverBefore = await page
      .getByTestId('profile-featured-shelf-cover')
      .boundingBox();
    const listenBefore = await page
      .getByTestId('profile-featured-shelf-listen')
      .boundingBox();
    await openFeaturedProfile(
      page,
      { width: 390, height: 844 },
      '&titles=long'
    );
    const title = page.getByTestId('profile-featured-shelf-title');
    await expect(title).toHaveAttribute('data-long', 'true');
    const fontSize = await title.evaluate(
      element => getComputedStyle(element).fontSize
    );
    expect(fontSize).toBe('19px');
    const coverAfter = await page
      .getByTestId('profile-featured-shelf-cover')
      .boundingBox();
    const listenAfter = await page
      .getByTestId('profile-featured-shelf-listen')
      .boundingBox();
    expect(coverAfter?.width).toBe(coverBefore?.width);
    expect(coverAfter?.height).toBe(coverBefore?.height);
    expect(listenAfter?.height).toBe(listenBefore?.height);
    await expect(title).not.toHaveCSS('text-overflow', 'ellipsis');
  });

  test('a small cover file never paints larger than itself', async ({
    page,
  }) => {
    await openFeaturedProfile(
      page,
      { width: 390, height: 844 },
      '&cover=small'
    );
    const art = page.getByTestId('profile-featured-shelf-art');
    const box = await art.boundingBox();
    expect(box?.width ?? 0).toBeLessThanOrEqual(64);
    expect(box?.height ?? 0).toBeLessThanOrEqual(64);
    const square = await page
      .getByTestId('profile-featured-shelf-cover')
      .boundingBox();
    expect(square?.width).toBe(148);
    expect(square?.height).toBe(148);
  });

  test('no picture drops the square and widens Listen', async ({ page }) => {
    await openFeaturedProfile(
      page,
      { width: 390, height: 844 },
      '&artwork=none'
    );
    await expect(page.getByTestId('profile-featured-shelf-cover')).toHaveCount(
      0
    );
    await expect(page.getByTestId('profile-featured-shelf')).toHaveAttribute(
      'data-artwork',
      'none'
    );
    const listen = await page
      .getByTestId('profile-featured-shelf-listen')
      .boundingBox();
    const shelf = await page
      .getByTestId('profile-featured-shelf')
      .boundingBox();
    expect(listen && shelf ? listen.width / shelf.width : 0).toBeGreaterThan(
      0.9
    );
  });

  test('no releases hides Home and Music and opens the first remaining tab', async ({
    page,
  }) => {
    // The demo show is twelve days from today. Keep the single-digit date under test.
    await page.clock.setFixedTime(new Date('2026-12-25T12:00:00Z'));
    await openFeaturedProfile(
      page,
      { width: 390, height: 844 },
      '&releases=none'
    );
    await expect(page.getByTestId('profile-featured-shelf')).toHaveCount(0);
    await expect(page.getByTestId('profile-events-card')).toHaveCount(0);
    const dates = page.getByTestId('profile-event-rows');
    await expect(dates.getByText('Upcoming')).toHaveCount(0);
    const first = dates.locator('.profile-song-row').first();
    await expect(first).toHaveCSS('height', '58px');
    await expect(first.locator('.profile-song-row-title')).toHaveCSS(
      'font-size',
      '16px'
    );
    await expect(first.locator('.profile-song-row-type')).toHaveCSS(
      'font-size',
      '13px'
    );
    await expect(
      dates.getByRole('link', { name: /Tickets for/ }).first()
    ).toHaveAttribute('href', /^https:/);
    await expect(first.locator('time')).toHaveText('Jan 6');
    const nav = page.getByTestId('profile-bottom-nav');
    await expect(
      nav.getByRole('button', { name: 'Home', exact: true })
    ).toHaveCount(0);
    await expect(
      nav.getByRole('button', { name: 'Music', exact: true })
    ).toHaveCount(0);
    await expect(
      nav.getByRole('button', { name: 'Events', exact: true })
    ).toHaveAttribute('aria-current', 'page');
  });

  test('no releases or events opens About', async ({ page }) => {
    await openFeaturedProfile(
      page,
      { width: 390, height: 844 },
      '&releases=none&events=empty'
    );
    await expect(page.getByTestId('profile-bottom-nav')).toHaveCount(0);
    const about = page
      .getByTestId('profile-content-scroll')
      .locator('div[data-testid=profile-primary-tab-about]');
    await expect(about).toBeVisible();
    await expect(about.getByText('About', { exact: true })).toBeHidden();
    await expect(about).toHaveCSS('border-top-width', '0px');
    await expect(about.locator('.profile-genre').first()).toHaveCSS(
      'border-top-width',
      '0px'
    );
    const booking = about.getByRole('link', { name: /Booking/ });
    await expect(booking).toHaveAttribute('href', /mode=contact/);
    await expect(booking).toHaveCSS('height', '58px');
    expect((await booking.boundingBox())?.x).toBe(20);
    await expect(booking.getByText('Booking')).toHaveCSS('font-size', '16px');
    await expect(booking.locator('span').nth(1)).toHaveCSS('font-size', '13px');
    await expect(
      page
        .getByTestId('profile-content-scroll')
        .getByTestId('profile-jovie-branding')
    ).toHaveCSS('padding-top', '32px');
  });

  test('200% text still shows the full shelf title', async ({ page }) => {
    await openFeaturedProfile(
      page,
      { width: 390, height: 844 },
      '&titles=long'
    );
    await page.addStyleTag({
      content: 'html { font-size: 200% !important; }',
    });
    const title = page.getByTestId('profile-featured-shelf-title');
    await expect(title).toBeVisible();
    await expect(title).toHaveCSS('font-size', '38px');
    const clipped = await title.evaluate(element => {
      return (
        element.scrollWidth > element.clientWidth + 1 ||
        element.scrollHeight > element.clientHeight + 1 ||
        getComputedStyle(element).textOverflow === 'ellipsis'
      );
    });
    expect(clipped).toBe(false);
  });
}

import { expect, test } from '@playwright/test';
import { openFeaturedProfile } from './profile-featured-art-admission';

export function registerProfileFeaturedShelfCaseTests() {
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
    await expect(
      page
        .getByTestId('profile-bottom-nav')
        .getByRole('button', { name: 'About' })
    ).toHaveAttribute('aria-current', 'page');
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

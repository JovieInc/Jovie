import { expect, test } from '@playwright/test';
import sharp from 'sharp';
import { contrastRatio, relativeLuminance } from './image-contrast-sample';
import { waitForSettledProfileLayout } from './profile-admission-layout';
import {
  DEMO_FEATURED_PROFILE,
  openFeaturedProfile,
} from './profile-featured-art-admission';
import { installPublicRouteMocks } from './public-surface-helpers';

export function registerProfileFeaturedShelfCaseTests() {
  test('phone identity stays in place and legible as white artwork loads', async ({
    page,
  }) => {
    const white = await sharp({
      create: { width: 320, height: 320, channels: 3, background: 'white' },
    })
      .png()
      .toBuffer();
    const pending = Promise.withResolvers<void>();
    await page.route(/white-building|night-ferry\.webp/, async route => {
      await pending.promise;
      await route.fulfill({ contentType: 'image/png', body: white });
    });
    const targets = page.locator(
      '.profile-lead-media, .profile-lead-copy, .profile-glass-pill, .profile-featured-shelf-listen'
    );
    const measure = () =>
      targets.evaluateAll(nodes =>
        nodes
          .filter(node => node.getBoundingClientRect().width)
          .flatMap(node => {
            const { x, y, width, height } = node.getBoundingClientRect();
            return [x, y, width, height];
          })
      );
    await openFeaturedProfile(page, { width: 390, height: 844 });
    const before = await measure();
    pending.resolve();
    await page
      .locator('.profile-lead img')
      .evaluateAll(images =>
        Promise.all(images.map(image => (image as HTMLImageElement).decode()))
      );
    const after = await measure();
    expect(after.length).toBeGreaterThanOrEqual(24);
    expect(after).toHaveLength(before.length);
    for (const [index, value] of after.entries()) {
      expect(Math.abs(before[index] - value)).toBeLessThanOrEqual(1);
    }
    for (const target of [
      page.getByTestId('profile-identity-link'),
      page.getByTestId('profile-identity-handle'),
      page.locator('.profile-phone-identity .profile-glass-pill'),
    ]) {
      // Sample a blank part of each line, including the translucent pill face.
      const { data, info } = await sharp(await target.screenshot())
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const offset =
        (Math.floor(info.height / 2) * info.width + info.width - 6) * 3;
      const bg = relativeLuminance(
        data[offset],
        data[offset + 1],
        data[offset + 2]
      );
      const fg = await target.evaluate(element => {
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Cannot sample text color');
        context.fillStyle = getComputedStyle(element).color;
        context.fillRect(0, 0, 1, 1);
        return Array.from(context.getImageData(0, 0, 1, 1).data);
      });
      const blend = (channel: number) =>
        data[offset + channel] +
        ((fg[channel] - data[offset + channel]) * fg[3]) / 255;
      expect(
        contrastRatio(bg, relativeLuminance(blend(0), blend(1), blend(2)))
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  test('phone identity has a frosted button and bare icons and a dimmed portrait behind the name', async ({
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
      '36px'
    );
    await expect(header.getByRole('button', { name: 'Get Alerts' })).toHaveCSS(
      'height',
      '44px'
    );
    const social = header
      .getByTestId('profile-identity-social-row')
      .getByRole('link');
    await expect(social).toHaveCount(2);
    const pill = await header.locator('.profile-glass-pill').boundingBox();
    expect(pill).toMatchObject({ x: 160, width: 124, height: 36 });
    for (const link of await social.all()) {
      await expect(link).toHaveCSS('border-width', '0px');
      await expect(link).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      await expect(link.locator('svg')).toHaveCSS('width', '20px');
    }
    const name = header.getByTestId('profile-identity-link');
    await expect(name).toHaveCSS('font-size', '27px');
    const cover = page.getByTestId('profile-featured-shelf-cover');
    const strip = page.getByTestId('profile-tab-bar');
    const compact = page.getByTestId('profile-compact-artist');
    await expect(compact).toHaveCSS('opacity', '0');
    const scroll = page.getByTestId('profile-content-scroll');
    expect((await cover.boundingBox())?.y).toBe(280);
    await scroll.evaluate(node => {
      node.scrollTop = 100;
    });
    await expect(compact).toHaveCSS('opacity', '0');
    await strip.getByRole('button', { name: 'Music', exact: true }).click();
    await expect(strip).toHaveAttribute('data-stuck', 'true');
    await expect
      .poll(async () => {
        const bar = await strip.boundingBox();
        const box = await cover.boundingBox();
        return bar && box ? box.y - bar.y - bar.height : null;
      })
      .toBe(28);
    await expect(compact).toHaveCSS('opacity', '1');
    await expect(compact).toHaveCSS('font-size', '16px');
    await expect(compact).toHaveCSS('font-weight', '600');
    await expect(compact).toHaveText(
      await header.getByTestId('profile-identity-link').innerText()
    );
    await expect(compact.locator('img')).toHaveCSS('width', '32px');
    await expect(strip.locator('.profile-tabs')).toHaveCSS('height', '56px');
    const photo = header.locator('.profile-phone-backdrop > div');
    await expect(photo).toHaveCSS(
      'filter',
      'blur(32px) brightness(0.66) saturate(0.8)'
    );

    await expect(cover).toHaveCSS('box-shadow', 'none');
    await expect(
      page.locator('.profile-featured-shelf-listen').first()
    ).toHaveCSS('background-color', 'rgb(242, 242, 243)');
    const icon = strip.locator('.profile-tab-strip__icon').first();
    expect(
      await icon.evaluate(
        el => el.getBoundingClientRect().y + el.clientHeight / 2
      )
    ).toBe(28);
    expect(
      (await strip.locator('.profile-tabs-capsule').boundingBox())?.y
    ).toBe(10);
    await expect(header.getByTestId('profile-identity-link')).toHaveCSS(
      'color',
      'rgb(255, 255, 255)'
    );
    await page.setViewportSize({ width: 1440, height: 960 });
    await expect(page.locator('.profile-phone-backdrop')).toHaveCount(0);
    await expect(page.getByTestId('profile-cover-accent-line')).toBeVisible();
  });

  test('glass tabs stay legible over white artwork and respect reduced transparency', async ({
    page,
  }) => {
    await openFeaturedProfile(
      page,
      { width: 390, height: 844 },
      '&cover=bright&releases=forty'
    );
    const tabs = page.locator('.profile-tabs');
    expect(await tabs.boundingBox()).toEqual({
      x: 20,
      y: 204,
      width: 350,
      height: 48,
    });
    await expect(tabs.locator('.profile-tab-strip__lens')).toHaveCount(0);
    const scroll = page.getByTestId('profile-content-scroll');
    const cover = page.getByTestId('profile-featured-shelf-cover');
    const documentY = () =>
      cover.evaluate(
        el =>
          el.getBoundingClientRect().y +
          (el.closest('.profile-content-scroll-region')?.scrollTop ?? 0)
      );
    const start = await documentY();
    await scroll.evaluate(el => {
      el.scrollTop = 300;
    });
    await expect(page.getByTestId('profile-compact-artist')).toHaveCSS(
      'opacity',
      '1'
    );
    await expect(tabs.locator('button')).toHaveCount(4);
    await expect(tabs.getByRole('button', { name: 'Home' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    for (const button of await tabs.locator('button').all()) {
      await expect(button).toHaveCSS('height', '48px');
      const contrast = await button.evaluate(el => {
        const rgba = (node: Element, prop: 'color' | 'backgroundColor') =>
          (getComputedStyle(node)[prop].match(/[\d.]+/g) ?? []).map(Number);
        const over = (top: number[], bottom: number[]) =>
          bottom.map((v, i) => v + ((top[i] ?? v) - v) * (top[3] ?? 1));
        const luminance = (rgb: number[]) =>
          rgb.reduce(
            (sum, c, i) =>
              sum +
              ([0.2126, 0.7152, 0.0722][i] ?? 0) *
                (c <= 10 ? c / 3294.6 : ((c / 255 + 0.055) / 1.055) ** 2.4),
            0
          );
        const bar = el.closest('.profile-tabs');
        const capsule = bar?.querySelector('.profile-tabs-capsule');
        if (!bar || !capsule) return 0;
        const filter = getComputedStyle(bar).backdropFilter;
        const brightness = Number(
          filter.match(/brightness\(([\d.]+)\)/)?.[1] ?? 1
        );
        const base = over(
          rgba(bar, 'backgroundColor'),
          Array(3).fill(255 * brightness)
        );
        const bg = el.hasAttribute('aria-current')
          ? over(rgba(capsule, 'backgroundColor'), base)
          : base;
        return (
          (luminance(over(rgba(el, 'color'), bg)) + 0.05) /
          (luminance(bg) + 0.05)
        );
      });
      expect(contrast).toBeGreaterThanOrEqual(4.5);
    }
    expect(Math.abs((await documentY()) - start)).toBeLessThanOrEqual(1);
    const share = page.getByTestId('profile-header-share');
    await expect(share).toBeHidden();
    await scroll.evaluate(el => {
      el.scrollTop -= 20;
    });
    await expect(tabs).toHaveCSS('height', '56px');
    await scroll.evaluate(el => {
      el.scrollTop -= 10;
    });
    await expect(tabs).toHaveCSS('height', '104px');
    await expect(share).toBeVisible();
    expect(Math.abs((await documentY()) - start)).toBeLessThanOrEqual(1);
    await expect
      .poll(
        async () =>
          (await tabs.locator('.profile-tabs-capsule').boundingBox())?.y
      )
      .toBe(56);
    await page.getByTestId('profile-compact-artist').click();
    await expect.poll(() => scroll.evaluate(el => el.scrollTop)).toBe(0);
    await expect(tabs).toHaveCSS('height', '48px');
    await page.evaluate(() => {
      document.documentElement.dataset.reducedTransparency = 'true';
    });
    await expect(tabs).toHaveCSS('backdrop-filter', 'none');
    await expect(tabs).toHaveCSS('background-color', 'rgb(20, 21, 24)');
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

  test('long title wraps at 18px without moving the cover or Listen', async ({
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
    expect(fontSize).toBe('18px');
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
    expect(square?.width).toBe(120);
    expect(square?.height).toBe(120);
  });

  test('no picture drops the square and widens the copy', async ({ page }) => {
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
    const title = await page
      .getByTestId('profile-featured-shelf-title')
      .boundingBox();
    expect(title).toMatchObject({ x: 20, width: 350 });
    expect(listen).toMatchObject({ x: 20, width: 124, height: 36 });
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
    await expect(title).toHaveCSS('font-size', '36px');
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

import { expect, test } from '@playwright/test';
import { runDspInteraction } from './utils/public-surface-helpers';

const STORY_ID = 'public-routes-releasesmartlink--web-196-legacy-fallback';
const VIEWPORTS = [
  { name: 'short desktop', width: 1280, height: 720 },
  { name: 'short mobile', width: 390, height: 520 },
  { name: 'tall desktop', width: 1280, height: 1000 },
] as const;

test.use({ actionTimeout: 5_000, colorScheme: 'dark' });

for (const viewport of VIEWPORTS) {
  test(`smart-link services and footer remain reachable on ${viewport.name}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport);
    // Component fixtures never follow music handoffs or send analytics.
    await page.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        url.origin ===
          new URL(testInfo.project.use.baseURL ?? 'http://localhost:6006')
            .origin &&
        !url.pathname.startsWith('/api/')
      ) {
        return route.continue();
      }
      if (request.resourceType() === 'image') {
        return route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640"><rect width="640" height="640" fill="#202124"/></svg>',
        });
      }
      return route.fulfill({ contentType: 'application/json', body: '{}' });
    });

    await page.goto(
      `/iframe.html?id=${STORY_ID}&viewMode=story&globals=theme:dark`,
      {
        waitUntil: 'domcontentloaded',
      }
    );
    const dial = page.getByTestId('action-dial');
    const listbox = dial.getByRole('listbox', {
      name: 'Choose a streaming service',
    });
    const action = dial.getByRole('link', { name: /^Listen on / });
    const byline = page.getByTestId('smart-link-artist-byline');
    await expect(listbox).toHaveAccessibleDescription(
      'Swipe or use the arrow keys to switch.'
    );
    await expect(dial.getByRole('link')).toHaveCount(1);
    await expect(dial.getByTestId('action-dial-selection')).toHaveCount(0);
    await expect(listbox).toBeVisible();

    const actionBox = await action.boundingBox();
    const listboxBox = await listbox.boundingBox();
    if (!actionBox || !listboxBox) {
      throw new Error('Missing smart-link reel geometry');
    }
    expect(
      Math.abs(
        actionBox.y +
          actionBox.height / 2 -
          (listboxBox.y + listboxBox.height / 2)
      )
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(
        actionBox.x +
          actionBox.width / 2 -
          (listboxBox.x + listboxBox.width / 2)
      )
    ).toBeLessThanOrEqual(1);
    expect(actionBox.height).toBeGreaterThanOrEqual(44);

    // Reuse the public-route admission checks, including normal pointer clicks
    // on each service, canonical provider URLs and the non-Spotify requirement.
    expect(await runDspInteraction(page)).toBe(true);

    await listbox.focus();
    await listbox.press('Home');
    await expect(listbox.getByRole('option').first()).toHaveAttribute(
      'aria-selected',
      'true'
    );
    const firstHref = await action.getAttribute('href');
    if (!firstHref) throw new Error('Missing first provider destination');
    await listbox.press('ArrowDown');
    const selected = listbox.getByRole('option', { selected: true });
    await expect(selected).toHaveAttribute('data-dial-offset', '0');
    await expect(listbox).toHaveAttribute(
      'aria-activedescendant',
      (await selected.getAttribute('id')) ?? ''
    );
    await expect(listbox).toBeFocused();
    await expect(listbox).not.toHaveCSS('box-shadow', 'none');
    await expect(action).not.toHaveAttribute('href', firstHref);
    expect((await selected.boundingBox())?.height).toBeGreaterThanOrEqual(44);

    await byline.scrollIntoViewIfNeeded();
    await byline.click({ trial: true });
    const privacy = page
      .locator('footer')
      .getByRole('link', { name: 'Privacy', exact: true });
    await privacy.scrollIntoViewIfNeeded();
    await privacy.click({ trial: true });
    await page.screenshot({
      path: testInfo.outputPath(`${viewport.width}x${viewport.height}.png`),
      fullPage: true,
    });
  });
}

const ALERTS_STORY_ID = 'public-routes-releasesmartlink-states--get-alerts';

for (const [width, height] of [
  [390, 844],
  [390, 650],
  [1440, 900],
] as const) {
  test(`Listen and Get Alerts are both in view at ${width}x${height}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.goto(
      `/iframe.html?id=${ALERTS_STORY_ID}&viewMode=story&globals=theme:dark`,
      { waitUntil: 'domcontentloaded' }
    );
    const listen = page.getByRole('link', { name: /^Listen on / });
    const alerts = page.getByRole('button', { name: 'Get Alerts' });
    await expect(listen).toBeInViewport({ ratio: 1 });
    await expect(alerts).toBeInViewport({ ratio: 1 });
    // The return line has its own space, so nothing moves when it shows.
    const before = await page.getByTestId('release-alerts').boundingBox();
    await page.evaluate(() => {
      sessionStorage.setItem(
        `jovie:smartlink:listened:${location.pathname}`,
        '1'
      );
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(
      page.getByText('A short email when new music is out.')
    ).toBeVisible();
    expect(await page.getByTestId('release-alerts').boundingBox()).toEqual(
      before
    );
    await page.screenshot({
      path: testInfo.outputPath(`alerts-${width}x${height}.png`),
    });
  });
}

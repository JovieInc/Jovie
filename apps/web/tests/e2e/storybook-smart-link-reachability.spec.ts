import { expect, type Locator, test } from '@playwright/test';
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
      page.getByText('Join the artist’s list for new music.')
    ).toBeVisible();
    expect(await page.getByTestId('release-alerts').boundingBox()).toEqual(
      before
    );
    await page.screenshot({
      path: testInfo.outputPath(`alerts-${width}x${height}.png`),
    });
  });
}

function observeListenAction(action: Locator) {
  return action.evaluateHandle(link => {
    const shell = link.parentElement;
    const dial = link.closest('fieldset');
    if (!shell || !dial) throw new Error('Missing reel action');
    const start = shell.getBoundingClientRect();
    const color = getComputedStyle(link).backgroundColor;
    const animations = new Set<Animation>();
    const selections = new Set<string>();
    const touches: number[] = [];
    let activations = 0;
    const onActivate = () => {
      activations++;
    };
    const onTouch = (event: PointerEvent) => {
      if (event.isTrusted && event.pointerType === 'touch') {
        touches.push(event.timeStamp);
      }
    };
    link.addEventListener('click', onActivate);
    dial.addEventListener('pointerdown', onTouch);
    let changedFrames = 0;
    let maxShift = 0;
    let frames = 0;
    let frame = 0;
    const sample = () => {
      frames++;
      for (const animation of shell.getAnimations()) animations.add(animation);
      const current = shell.getBoundingClientRect();
      for (const key of ['x', 'y', 'width', 'height'] as const) {
        maxShift = Math.max(maxShift, Math.abs(current[key] - start[key]));
      }
      const selected = dial.querySelector('[aria-selected="true"]');
      if (selected) selections.add(selected.id);
      if (
        !link.isConnected ||
        link.parentElement !== shell ||
        link.lastElementChild?.textContent !== 'Listen' ||
        getComputedStyle(shell).opacity !== '1' ||
        getComputedStyle(link).backgroundColor !== color
      ) {
        changedFrames++;
      }
      frame = requestAnimationFrame(sample);
    };
    sample();
    return () => {
      cancelAnimationFrame(frame);
      link.removeEventListener('click', onActivate);
      dial.removeEventListener('pointerdown', onTouch);
      return {
        frames,
        activations,
        selections: selections.size,
        pulses: animations.size,
        maxShift,
        changedFrames,
        touchMs: touches.map(time => Math.round(time - touches[0])),
      };
    };
  });
}

function adjacentService(dial: Locator, offset: -1 | 1) {
  return dial.locator(`[data-dial-offset="${offset}"]`).evaluate(row => {
    const box = row.getBoundingClientRect();
    return {
      point: { x: box.x + box.width / 2, y: box.y + box.height / 2 },
      name: row.lastElementChild?.textContent,
    };
  });
}

async function settledService(dial: Locator) {
  await expect(dial).toHaveAttribute('data-state', 'idle');
  const selected = dial.getByRole('option', { selected: true });
  await expect(selected).toHaveAttribute('data-dial-offset', '0');
  const name = await selected.locator('span').last().innerText();
  const link = dial.getByRole('link');
  await expect(link).toHaveAccessibleName(`Listen on ${name}`);
  await expect(link).toHaveAttribute('data-dsp-provider', /.+/);
  await expect(link).toHaveAttribute('href', /^https:\/\//);
  return { name, href: await link.getAttribute('href') };
}

for (const [width, height] of [
  [390, 844],
  [1440, 960],
] as const) {
  for (const [size, count] of [
    ['five', 5],
    ['nine', 9],
  ] as const) {
    test(`Listen stays steady through fast scrolling at ${width}px with ${count} services`, async ({
      page,
      baseURL,
    }, testInfo) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.addInitScript(() => {
        Object.defineProperty(window, 'matchMedia', {
          configurable: false,
          writable: false,
          value: window.matchMedia.bind(window),
        });
      });
      const origin = new URL(baseURL ?? 'http://localhost:6006').origin;
      await page.context().route('**/*', route => {
        const request = route.request();
        const url = new URL(request.url());
        return url.origin === origin &&
          request.method() === 'GET' &&
          !url.pathname.startsWith('/api/')
          ? route.continue()
          : route.abort();
      });
      await page.goto(
        `/iframe.html?id=public-routes-releasesmartlink-states--wheel-${size}-services&viewMode=story&globals=theme:dark`,
        { waitUntil: 'domcontentloaded' }
      );
      const dial = page.getByTestId('action-dial');
      const action = dial.getByRole('link', { name: /^Listen on / });
      await expect(action).toBeVisible({ timeout: 60_000 });
      await expect(page.locator('html')).toHaveClass(/\bdark\b/);
      await expect(dial.getByRole('option').first()).toHaveAttribute(
        'aria-setsize',
        String(count)
      );
      expect(
        await page.evaluate(
          () =>
            matchMedia('(prefers-reduced-motion: no-preference)').matches &&
            !matchMedia('(prefers-reduced-motion: reduce)').matches
        )
      ).toBe(true);
      await page.evaluate(() => document.fonts.ready.then(() => true));
      await dial.scrollIntoViewIfNeeded();
      const start = await settledService(dial);
      const observer = await observeListenAction(action);
      await dial.evaluate(async (node, services) => {
        for (let i = 0; i < services + 5; i++) {
          node.dispatchEvent(
            new WheelEvent('wheel', {
              deltaY: i < services + 2 ? 52 : -52,
              bubbles: true,
              cancelable: true,
            })
          );
          await new Promise(resolve => requestAnimationFrame(resolve));
        }
      }, count);
      const wheel = await settledService(dial);
      const rect = await action.boundingBox();
      if (!rect) throw new Error('Missing Listen action after scroll');
      const cdp = await page.context().newCDPSession(page);
      const x = rect.x + rect.width / 2;
      const y = rect.y + rect.height / 2 + 60;
      for (const offset of [0, -18, -46, -82, -110, -138, -90, -60]) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: offset === 0 ? 'touchStart' : 'touchMove',
          touchPoints: [{ x, y: y + offset }],
        });
        await page.evaluate(
          () => new Promise(resolve => requestAnimationFrame(resolve))
        );
      }
      await expect(dial).toHaveAttribute('data-state', 'drag');
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      });
      const swipe = await settledService(dial);
      const metrics = await observer.evaluate(finish => finish());
      console.log(
        `[reel] ${JSON.stringify({ width, count, start, wheel, swipe, metrics })}`
      );
      expect(wheel.href).not.toBe(start.href);
      expect(metrics.selections).toBeGreaterThanOrEqual(3);
      expect(metrics.pulses).toBe(0);
      expect(metrics.changedFrames).toBe(0);
      expect(metrics.maxShift).toBeLessThanOrEqual(0.5);

      const next = await adjacentService(dial, 1);
      const prev = await adjacentService(dial, -1);
      const burst = [next, next, prev, next, prev, prev, next, next];
      const taps = await observeListenAction(action);
      for (const [index, row] of burst.entries()) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [row.point],
        });
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchEnd',
          touchPoints: [],
        });
        if (index === 0) {
          await expect(
            dial.getByRole('option', { selected: true }).locator('span').last()
          ).toHaveText(next.name ?? '');
        }
        await page.evaluate(
          () => new Promise(resolve => requestAnimationFrame(resolve))
        );
      }
      const settled = await settledService(dial);
      const tapMetrics = await taps.evaluate(finish => finish());
      console.log(
        `[reel-taps] ${JSON.stringify({ width, count, swipe, settled, tapMetrics })}`
      );
      expect(tapMetrics.touchMs).toHaveLength(burst.length);
      expect(tapMetrics.selections).toBeGreaterThanOrEqual(2);
      expect(tapMetrics.activations).toBe(0);
      expect(tapMetrics.pulses).toBe(0);
      expect(tapMetrics.changedFrames).toBe(0);
      expect(tapMetrics.maxShift).toBeLessThanOrEqual(0.5);
      await page.screenshot({
        path: testInfo.outputPath(`reel-${count}-${width}x${height}.png`),
      });
    });
  }
}

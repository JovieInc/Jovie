import { expect, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import {
  configureShellNavigation,
  waitForShellLayout,
} from './utils/shell-navigation';

configureShellNavigation('no-preference');

test.use({
  storageState: { cookies: [], origins: [] },
  viewport: { width: 1440, height: 900 },
});

test.describe('shell elevation', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('search takes focus without moving the pushed canvas', async ({
    page,
  }) => {
    await page.goto(
      '/api/dev/test-auth/enter?persona=creator-ready&redirect=/app/chat%3Fpanel%3Dprofile',
      { waitUntil: 'domcontentloaded' }
    );
    const main = page.locator('main#main-content');
    const rail = page.locator('#shell-artist-profile-rail');
    await expect(rail).toHaveAttribute('data-rail-phase', 'open');
    await expect(rail).toHaveCSS('background-color', 'rgb(26, 27, 30)');
    await expect(page.getByTestId('app-shell-right-rail')).toHaveCSS(
      'padding-inline-start',
      '8px'
    );
    await page.evaluate(() => document.fonts.ready);
    const bounds = await main.boundingBox();
    expect(bounds).not.toBeNull();
    expect((await rail.boundingBox())?.x).toBeGreaterThan(
      bounds!.x + bounds!.width
    );
    await main
      .getByRole('button', { name: 'Search Jovie', exact: true })
      .click();
    const search = page.getByRole('dialog').filter({ visible: true });
    await expect(search).toHaveCSS('background-color', 'rgb(35, 36, 39)');
    await expect
      .poll(() => search.evaluate(el => el.contains(document.activeElement)))
      .toBe(true);
    expect(await main.boundingBox()).toEqual(bounds);
    await page.keyboard.press('Escape');
    await expect(search).toHaveCount(0);
    expect(await main.boundingBox()).toEqual(bounds);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(main).toHaveCSS('width', '390px');
    await expect(main).toHaveCSS('border-width', '0px');
  });

  for (const route of [
    APP_ROUTES.CHAT,
    APP_ROUTES.LIBRARY,
    APP_ROUTES.CALENDAR,
    APP_ROUTES.SETTINGS_CONNECTORS,
  ]) {
    test(`keeps the raised canvas continuous on ${route}`, async ({ page }) => {
      await page.goto(
        `/api/dev/test-auth/enter?persona=creator-ready&redirect=${route}`,
        { waitUntil: 'domcontentloaded' }
      );
      const frame = page.locator('[data-app-shell-frame="true"]');
      const main = frame.locator('main#main-content');
      const sidebar = frame
        .locator('[data-sidebar="sidebar"]')
        .filter({ visible: true });
      await expect(main).toBeVisible();
      await expect(sidebar).toBeVisible();
      await expect(page).toHaveURL(url => url.pathname === route);
      await expect(async () => {
        const base = await frame.evaluate(
          el => getComputedStyle(el).backgroundColor
        );
        expect(base).toBe('rgb(7, 8, 10)');
        await expect(sidebar).toHaveCSS('background-color', base);
        await expect(main).toHaveCSS('background-color', 'rgb(19, 20, 23)');
        const header = main.locator('[data-app-shell-header]');
        const body = main.locator('[data-app-shell-main-content]');
        await expect(body).toBeVisible();
        await expect(body).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
        if (route === APP_ROUTES.SETTINGS_CONNECTORS) {
          await expect(header).toHaveCount(0);
        } else {
          await expect(header).toBeVisible();
          await expect(header).toHaveCSS(
            'background-color',
            'rgba(0, 0, 0, 0)'
          );
        }
        const rim = await main.evaluate(el => {
          const style = getComputedStyle(el, '::after');
          return {
            radius: style.borderRadius,
            shadow: style.boxShadow,
            pointerEvents: style.pointerEvents,
            border: getComputedStyle(el).borderWidth,
          };
        });
        expect(rim.shadow).toMatch(/1px inset/);
        expect(rim.pointerEvents).toBe('none');
        expect(rim.border).toBe('0px');
        await expect(main).toHaveCSS('border-radius', rim.radius);
      }).toPass({ timeout: 10000 });
    });
  }
});

test('hovering and closing either preview keeps every main-plane frame fixed', async ({
  page,
}, testInfo) => {
  await page.goto(
    '/api/dev/test-auth/enter?persona=creator-ready&redirect=/app',
    { waitUntil: 'domcontentloaded' }
  );
  // Home can show setup instead of the queue toolbar. Wait for the real
  // workspace, then focus the shell search control shared by both states.
  await expect(page.getByTestId('opportunity-inbox-page')).toBeVisible();
  const anchor = page
    .locator('main#main-content')
    .getByRole('button', { name: 'Search Jovie', exact: true });
  await expect(anchor).toBeVisible();
  const control = (side: 'left' | 'right') =>
    page
      .locator(`[data-rail-toggle="${side}"]:not([inert] *)`)
      .filter({ visible: true });

  for (const side of ['left', 'right'] as const) {
    await expect(control(side)).toHaveCount(1);
    if ((await control(side).getAttribute('aria-pressed')) === 'true') {
      await control(side).click();
    }
  }
  await anchor.focus();
  await page.mouse.move(700, 450);
  await expect(page.locator('#shell-left-rail')).toHaveAttribute(
    'data-rail-phase',
    'closed'
  );
  await expect(page.locator('#shell-artist-profile-rail')).toHaveAttribute(
    'data-rail-phase',
    'closed'
  );
  await page.evaluate(() => document.fonts.ready);
  await waitForShellLayout(page);

  // Model the inspector's 6px exiting travel deterministically. Hidden
  // overflow still accepts programmatic scrolling (including scrollIntoView),
  // even when endpoint-only hover assertions happen to miss the displacement.
  const travel = await page.evaluate(() => {
    const plane = document.querySelector<HTMLElement>(
      '[data-app-shell-main-plane]'
    )!;
    const main = document.querySelector('main#main-content')!;
    const before = main.getBoundingClientRect().x;
    const position = plane.style.position;
    plane.style.position = 'relative';
    const exitingEdge = document.createElement('span');
    exitingEdge.setAttribute('aria-hidden', 'true');
    exitingEdge.style.cssText =
      'position:absolute;left:calc(100% + 6px);top:0;width:1px;height:1px;pointer-events:none';
    plane.append(exitingEdge);
    plane.scrollLeft = 6;
    const result = {
      scroll: plane.scrollLeft,
      displacement: main.getBoundingClientRect().x - before,
    };
    exitingEdge.remove();
    plane.scrollLeft = 0;
    plane.style.position = position;
    return result;
  });
  expect(travel).toEqual({ scroll: 0, displacement: 0 });

  const samples: { side: string; x: number; width: number; scroll: number }[] =
    [];
  for (const side of ['left', 'right'] as const) {
    const before = await page.locator('main#main-content').boundingBox();
    expect(before).not.toBeNull();
    const sampler = await page.evaluateHandle(() => {
      const plane = document.querySelector<HTMLElement>(
        '[data-app-shell-main-plane]'
      )!;
      const main = document.querySelector('main#main-content')!;
      const probe = {
        frames: [] as { x: number; width: number; scroll: number }[],
        raf: 0,
      };
      const sample = () => {
        const box = main.getBoundingClientRect();
        probe.frames.push({
          x: box.x,
          width: box.width,
          scroll: plane.scrollLeft,
        });
      };
      const tick = () => {
        sample();
        probe.raf = requestAnimationFrame(tick);
      };
      tick();
      return {
        frames: probe.frames,
        sample,
        stop: () => cancelAnimationFrame(probe.raf),
      };
    });
    // Since #22207 the left navigation opens only on explicit activation
    // (no hover preview); the right inspector still previews on hover.
    // Either way the main plane must not move.
    const hoverExpanded = side === 'right' ? 'true' : 'false';
    for (let cycle = 0; cycle < 5; cycle++) {
      await control(side).hover();
      await expect(control(side)).toHaveAttribute(
        'aria-expanded',
        hoverExpanded
      );
      await expect(anchor).toBeFocused();
      await waitForShellLayout(page);
      await sampler.evaluate(probe => probe.sample());
      await page.mouse.move(700, 450);
      await expect(control(side)).toHaveAttribute('aria-expanded', 'false');
      await waitForShellLayout(page);
      await sampler.evaluate(probe => probe.sample());
    }
    const frames = await sampler.evaluate(probe => {
      probe.stop();
      return probe.frames;
    });
    await sampler.dispose();
    expect(frames.length).toBeGreaterThan(10);
    for (const frame of frames) {
      expect(frame.x).toBeCloseTo(before!.x, 1);
      expect(frame.width).toBeCloseTo(before!.width, 1);
      expect(frame.scroll).toBe(0);
    }
    samples.push(...frames.map(frame => ({ side, ...frame })));
  }
  await expect(anchor).toBeFocused();
  await testInfo.attach('continuous-main-plane-geometry', {
    body: JSON.stringify(samples),
    contentType: 'application/json',
  });
});

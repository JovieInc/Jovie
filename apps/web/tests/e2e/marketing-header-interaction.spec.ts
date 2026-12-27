import type { Page } from '@playwright/test';
import { syntheticBrowser } from '../../../../scripts/lib/synthetic-browser.cjs';
import { expect, test } from './setup';

// Anonymous public header: no authenticated session or provider fixture needed.
test.use({ storageState: { cookies: [], origins: [] } });

const headerSelector = '.marketing-glass-header';
const actionSelector =
  '.marketing-glass-header__nav-link:visible, [data-size="marketing-header"][data-variant="ghost"]:visible, .marketing-glass-header__text-link:visible, .marketing-glass-header__cta:visible';

async function openHeader(
  page: Page,
  width: number,
  path = '/artist-profiles'
) {
  await page.setViewportSize({ width, height: 1000 });
  await page.goto(path);
  await expect(page.locator(headerSelector)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  // Wait for the scroll observer to hydrate before instrumenting controls.
  await page.evaluate(() => window.scrollTo(0, 240));
  await expect(page.getByTestId('header-nav')).toHaveAttribute(
    'data-scrolled',
    'true'
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.getByTestId('header-nav')).not.toHaveAttribute(
    'data-scrolled',
    'true'
  );
}

async function assertHeadingClear(page: Page) {
  await expect
    .poll(
      async () => {
        const header = await page
          .locator('.marketing-glass-header__shell')
          .boundingBox();
        const heading = await page
          .getByRole('heading', { level: 1 })
          .boundingBox();
        if (!header || !heading) return false;
        return heading.y >= header.y + header.height;
      },
      { message: 'Growing header must not obscure the first heading' }
    )
    .toBe(true);
}

async function assertTargets(page: Page) {
  const targets = await page.locator(actionSelector).evaluateAll(elements =>
    elements.map(element => {
      const face = element.getBoundingClientRect();
      const pseudo = getComputedStyle(element, '::before');
      const width = Math.max(face.width, Number.parseFloat(pseudo.width) || 0);
      const height = Math.max(
        face.height,
        Number.parseFloat(pseudo.height) || 0
      );
      const left = face.x + (face.width - width) / 2;
      const top = face.y + (face.height - height) / 2;
      const points = [
        [left + width / 2, top + 1],
        [left + width / 2, top + height - 1],
        [left + 1, top + height / 2],
        [left + width - 1, top + height / 2],
      ];
      const shell = element.closest('nav')?.getBoundingClientRect();
      if (!shell) throw new Error('Missing header shell');
      return {
        name: element.textContent,
        width,
        height,
        contained: top >= shell.top && top + height <= shell.bottom,
        owned: points.every(([x, y]) => {
          const hit = document.elementFromPoint(x, y);
          return hit !== null && element.contains(hit);
        }),
        rect: { left, top, right: left + width, bottom: top + height },
      };
    })
  );
  expect(targets.length).toBeGreaterThan(1);
  for (const target of targets) {
    expect(target.width, `${target.name}: target width`).toBeGreaterThanOrEqual(
      44
    );
    expect(
      target.height,
      `${target.name}: target height`
    ).toBeGreaterThanOrEqual(44);
    expect(target.contained, `${target.name}: target stays inside header`).toBe(
      true
    );
    expect(
      target.owned,
      `${target.name}: each target edge belongs to its action`
    ).toBe(true);
  }
  for (let i = 0; i < targets.length; i += 1) {
    for (let j = i + 1; j < targets.length; j += 1) {
      const a = targets[i].rect;
      const b = targets[j].rect;
      const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      expect(
        overlapX > 0.5 && overlapY > 0.5,
        'Neighboring actions must not steal each other’s target'
      ).toBe(false);
    }
  }
  return targets;
}

test('marketing logo stays the name alone on desktop and mobile through scroll and focus', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const path of ['/artist-profiles', '/pricing', '/solutions/artists']) {
    for (const width of [1440, 390]) {
      await openHeader(page, width, path);
      const logoLink = page.getByTestId('site-logo-link');
      const name = logoLink.locator('svg');
      await expect(name).toHaveCount(1);
      await expect(logoLink.locator('[data-brand-mark-size]')).toHaveCount(0);
      for (const scrollY of [0, 240]) {
        await page.evaluate(y => window.scrollTo(0, y), scrollY);
        await logoLink.focus();
        const bounds = await name.boundingBox();
        expect(bounds?.height).toBe(24);
        // The drawing keeps its own proportions: 2295 x 728.
        expect(bounds?.width).toBeCloseTo((24 * 2295) / 728, 0);
      }
    }
  }
});

// Temporary (JOV-17949): delete with HomepageHeaderLogo.tsx and add
// '/' to the test above.
test('homepage logo keeps its 28px mark beside the name until its pictures are redrawn', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const width of [1440, 390]) {
    await openHeader(page, width, '/');
    const logoLink = page.getByTestId('site-logo-link');
    const mark = logoLink.locator('[data-brand-mark-size="28"]');
    const name = logoLink.locator('.homepage-header-logo__name');
    await expect(mark).toHaveCount(1);
    await expect(logoLink.locator('[data-wordmark-master]')).toHaveCount(0);
    await expect(name).toHaveCSS('opacity', '1');
    await page.evaluate(() => window.scrollTo(0, 240));
    await expect(name).toHaveCSS('opacity', '0');
    await expect(mark).toBeVisible();
  }
});

test('marketing header targets activate their own action and feedback follows rapid reversal', async ({
  page,
}) => {
  await openHeader(page, 1440);
  await assertTargets(page);
  await assertHeadingClear(page);
  const actions = page.locator(actionSelector);
  // Observe real pointer/keyboard events without leaving the public page or
  // submitting an external conversion during this geometry regression test.
  await actions.evaluateAll(elements =>
    elements.forEach(element => {
      element.setAttribute('data-test-activations', '0');
      element.addEventListener('click', event => {
        event.preventDefault();
        element.setAttribute(
          'data-test-activations',
          String(Number(element.getAttribute('data-test-activations')) + 1)
        );
      });
    })
  );
  for (const action of await actions.all()) {
    const box = await action.boundingBox();
    if (!box) throw new Error('Missing action bounds');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2 - 21);
    await expect(action).toHaveAttribute('data-test-activations', '1');
    // Arrive by keyboard. Firefox keeps a programmatic focus that follows a
    // mouse click non-:focus-visible even after Enter; Tab focus is visible
    // in every engine.
    await action.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(action).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(action).toHaveAttribute('data-test-activations', '2');
    expect(
      await action.evaluate(element => element.matches(':focus-visible'))
    ).toBe(true);
  }

  const first = actions.first();
  const last = actions.last();
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    await page.emulateMedia({ reducedMotion });
    const before = await first.boundingBox();
    for (let reversal = 0; reversal < 3; reversal += 1) {
      await first.hover();
      expect(await first.evaluate(element => element.matches(':hover'))).toBe(
        true
      );
      await last.hover();
      expect(await first.evaluate(element => element.matches(':hover'))).toBe(
        false
      );
      expect(await last.evaluate(element => element.matches(':hover'))).toBe(
        true
      );
    }
    expect(await first.boundingBox()).toEqual(before);
    await assertTargets(page);
    await assertHeadingClear(page);
  }
  await page.screenshot({
    caret: 'initial',
    path: test.info().outputPath('header-normal.png'),
  });
  await openHeader(page, 390);
  await expect(page.getByTestId('header-nav')).toBeVisible();
  const shell = await page
    .locator('.marketing-glass-header__shell')
    .boundingBox();
  expect(shell).not.toBeNull();
  expect(
    (shell?.x ?? -1) >= 0 && (shell?.x ?? 0) + (shell?.width ?? 0) <= 390
  ).toBe(true);
  await page.screenshot({
    caret: 'initial',
    path: test.info().outputPath('header-mobile.png'),
  });
});

test('marketing header contains growing controls without overlapping targets', async ({
  browser,
  browserName,
  baseURL,
}, testInfo) => {
  test.skip(
    browserName !== 'chromium',
    'Chromium native minimum font-size setting'
  );
  const enlargedBrowser = await browser.browserType().launch({
    channel: testInfo.project.use.channel,
    args: ['--blink-settings=minimumFontSize=40'],
  });
  try {
    const page = await enlargedBrowser.newPage(syntheticBrowser({ baseURL }));
    for (const width of [1440, 1024]) {
      await openHeader(page, width);
      expect(
        await page
          .locator('.marketing-glass-header__cta')
          .evaluate(element =>
            Number.parseFloat(getComputedStyle(element).fontSize)
          )
      ).toBeGreaterThanOrEqual(40);
      await assertTargets(page);
      await assertHeadingClear(page);
      await page.screenshot({
        path: testInfo.outputPath(`header-native40-${width}.png`),
      });
    }
    await openHeader(page, 1440);
    // Also exercise growth beyond the old fixed 44px row using the same
    // explicit text-enlargement method as the existing homepage contract.
    await page.locator(actionSelector).evaluateAll(elements =>
      elements.forEach(element => {
        (element as HTMLElement).style.fontSize = '64px';
      })
    );
    await assertTargets(page);
    await assertHeadingClear(page);
    await page.screenshot({
      caret: 'initial',
      path: testInfo.outputPath('header-font64.png'),
    });
  } finally {
    await enlargedBrowser.close();
  }
});

test('marketing header docks flush over the hero and fades its glass in on scroll', async ({
  page,
}) => {
  await openHeader(page, 1440);
  const header = page.getByTestId('header-nav');
  const readDock = () =>
    header.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return {
        top: rect.top,
        height: rect.height,
        scrolled: element.getAttribute('data-scrolled'),
        glassOpacity: Number.parseFloat(
          getComputedStyle(element, '::before').opacity
        ),
      };
    });

  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(async () => (await readDock()).glassOpacity).toBe(0);
  const atTop = await readDock();
  expect(atTop.top).toBe(0);
  expect(atTop.scrolled).toBeNull();

  await page.evaluate(() => window.scrollTo(0, 240));
  await expect(header).toHaveAttribute('data-scrolled', 'true');
  await expect.poll(async () => (await readDock()).glassOpacity).toBe(1);
  const scrolled = await readDock();
  // The glass fades in without moving or resizing the bar.
  expect(scrolled.top).toBe(atTop.top);
  expect(scrolled.height).toBe(atTop.height);

  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(header).not.toHaveAttribute('data-scrolled', 'true');
});

for (const route of ['/', '/artist-profiles']) {
  for (const width of [1440, 390]) {
    test(`sticky marketing header stays inside the public box at ${width}px on ${route}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(route);
      const header = page.getByTestId('header-nav');
      await expect(header).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      // The scroll attribute is a client-owned hydration receipt.
      await page.evaluate(() => window.scrollTo(0, 240));
      await expect(header).toHaveAttribute('data-scrolled', 'true');
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(header).not.toHaveAttribute('data-scrolled', 'true');

      const readGeometry = () =>
        header.evaluate(element => {
          const rect = element.getBoundingClientRect();
          const nav = element.querySelector('nav');
          if (!nav) throw new Error('Missing primary navigation');
          const navRect = nav.getBoundingClientRect();
          const style = getComputedStyle(element);
          const rim = getComputedStyle(element, '::before');
          const ruler = document.createElement('div');
          ruler.style.cssText =
            'position:absolute;visibility:hidden;width:var(--ds-public-content-max)';
          element.append(ruler);
          const maxWidth = Number.parseFloat(getComputedStyle(ruler).width);
          ruler.remove();
          return {
            left: rect.left,
            right: rect.right,
            top: rect.top,
            width: rect.width,
            height: rect.height,
            navLeft: navRect.left,
            navRight: navRect.right,
            viewport: document.documentElement.clientWidth,
            maxWidth,
            position: style.position,
            border: style.borderBottomWidth,
            rimLeft: rect.left + Number.parseFloat(rim.left),
            rimWidth: Number.parseFloat(rim.width),
            rimBorder: Number.parseFloat(rim.borderBottomWidth),
            rimOpacity: Number.parseFloat(rim.opacity),
          };
        });

      await expect.poll(async () => (await readGeometry()).rimOpacity).toBe(0);
      const before = await readGeometry();
      await page.evaluate(() => window.scrollTo(0, 240));
      await expect(header).toHaveAttribute('data-scrolled', 'true');
      await expect.poll(async () => (await readGeometry()).rimOpacity).toBe(1);
      const after = await readGeometry();

      for (const geometry of [before, after]) {
        expect(geometry.position).toBe('fixed');
        expect(geometry.top).toBe(0);
        expect(geometry.left).toBeGreaterThan(0);
        expect(geometry.right).toBeLessThan(geometry.viewport);
        expect(geometry.width).toBeLessThanOrEqual(geometry.maxWidth);
        expect(geometry.left).toBeCloseTo(
          geometry.viewport - geometry.right,
          0
        );
        expect(geometry.navLeft).toBeCloseTo(geometry.left, 0);
        expect(geometry.navRight).toBeCloseTo(geometry.right, 0);
        // No outer border; the glass behind the contained row spans the screen.
        expect(geometry.border).toBe('0px');
        expect(geometry.rimLeft).toBeCloseTo(0, 0);
        expect(geometry.rimWidth).toBeCloseTo(geometry.viewport, 0);
        expect(geometry.rimBorder).toBeGreaterThan(0);
      }
      expect(after.height).toBe(before.height);
      expect(after.width).toBe(before.width);
    });
  }
}

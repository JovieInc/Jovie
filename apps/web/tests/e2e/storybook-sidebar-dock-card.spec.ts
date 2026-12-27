import { expect, test } from '@playwright/test';
import { configureShellNavigation } from './utils/shell-navigation';

configureShellNavigation();
test.use({ colorScheme: 'dark', deviceScaleFactor: 1 });

for (const width of [1470, 1440, 1024, 390]) {
  for (const story of ['whats-new', 'long-content-whats-new']) {
    test(`What’s new keeps its artwork and action at ${width}px (${story})`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(
        `/iframe.html?id=shell-sidebardockcards--${story}&viewMode=story`
      );
      const card = page.getByRole('region', { name: 'What’s new' });
      await expect(card).toBeVisible();
      await expect(card.getByRole('link')).toHaveAttribute(
        'href',
        'https://jov.ie/changelog/2026-12-26'
      );
      await expect(card.getByRole('link')).toHaveText('Read update');
      await expect(
        card.getByRole('button', { name: "Dismiss what's new" })
      ).toBeVisible();
      const image = card.locator('img');
      await expect(image).toHaveAttribute('sizes', '256px');
      await image.evaluate(img => (img as HTMLImageElement).decode());
      const selected = new URL(
        await image.evaluate(img => (img as HTMLImageElement).currentSrc)
      );
      expect(selected.pathname).toBe(
        story === 'whats-new'
          ? '/images/changelog/sidebar-announcement.webp'
          : '/images/changelog/pricing-signup-plan-v2.webp'
      );
      expect(selected.searchParams.get('w')).toBe('256');
      expect((await card.boundingBox())?.height).toBeGreaterThanOrEqual(156);
      const title = card.getByRole('heading');
      await expect(title).toHaveCSS('-webkit-line-clamp', '2');
      expect(
        await card.evaluate(
          node =>
            node.scrollWidth <= node.clientWidth &&
            Array.from(node.querySelectorAll('a, button')).every(
              control =>
                node.getBoundingClientRect().right >=
                control.getBoundingClientRect().right
            )
        )
      ).toBe(true);
      await testInfo.attach(`whats-new-${story}-${width}.png`, {
        body: await card.screenshot({ animations: 'disabled' }),
        contentType: 'image/png',
      });
    });
  }
}

const post = 'https://jov.ie/changelog/2026-10-15';
const seenKey = 'jovie.sidebarDock.dock-story.seenRelease';

for (const action of ['picture', 'title', 'Read update', 'Enter', 'dismiss']) {
  test(`What’s new handles ${action} without leaving the app`, async ({
    page,
    context,
  }) => {
    await context.route('https://jov.ie/**', route =>
      route.fulfill({ contentType: 'text/html', body: '<main>Update</main>' })
    );
    await page.goto(
      '/iframe.html?id=shell-sidebardock--whats-new-only&viewMode=story'
    );
    const app = page.url();
    const card = page.getByRole('region', { name: 'What’s new' });
    const dismiss = card.getByRole('button', { name: "Dismiss what's new" });
    const link = card.getByRole('link', {
      name: 'Read update: Your latest releases',
    });
    await expect(card).toBeVisible();
    const seen = () => page.evaluate(key => localStorage.getItem(key), seenKey);
    expect(await seen()).toBeNull();
    const opened: string[] = [];
    context.on('page', tab => opened.push(tab.url()));
    if (action === 'dismiss') {
      await dismiss.click();
    } else {
      const popup = page.waitForEvent('popup');
      if (action === 'Enter') {
        await dismiss.focus();
        await page.keyboard.press('Tab');
        await expect(link).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(link).toBeFocused();
        expect(await seen()).toBeNull();
        await page.keyboard.press('Enter');
      } else if (action === 'Read update') {
        await link.click();
      } else {
        // Use real pointer coordinates so a broken stretched link fails.
        const picture = action === 'picture';
        const box = await (picture
          ? card.locator('img')
          : card.getByRole('heading')
        ).boundingBox();
        if (!box) throw new Error('Missing card content');
        await page.mouse.click(
          box.x + box.width / 2,
          box.y + (picture ? 8 : box.height / 2)
        );
      }
      await expect(await popup).toHaveURL(post);
    }
    await expect(card).toHaveCount(0);
    await expect(page).toHaveURL(app);
    expect(await seen()).toBe('dock-story-release');
    expect(opened).toHaveLength(action === 'dismiss' ? 0 : 1);
  });
}

test('picture card has even insets, quiet controls and keyboard focus', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(
    '/iframe.html?id=shell-sidebardockcards--long-content-whats-new&viewMode=story'
  );
  const card = page.getByRole('region', { name: 'What’s new' });
  const pill = card.getByRole('link');
  const close = card.getByRole('button');
  await expect(card).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await card.locator('img').evaluate(img => (img as HTMLImageElement).decode());
  await expect(card).toHaveCSS('padding', '12px');
  await expect(card).toHaveCSS('border-radius', '20px');
  for (const part of [card, pill, close]) {
    await expect(part).toHaveCSS('border-width', '0px');
    await expect(part).toHaveCSS('outline-style', 'none');
    // Tailwind may emit a list of transparent zero-size shadows.
    expect(
      await part.evaluate(el =>
        getComputedStyle(el)
          .boxShadow.split(/, (?=rgba?\()/)
          .every(
            shadow => shadow === 'none' || shadow.startsWith('rgba(0, 0, 0, 0)')
          )
      )
    ).toBe(true);
  }
  await expect(close).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(close).toHaveCSS('backdrop-filter', 'none');
  const geometry = await card.evaluate(el => {
    const bounds = el.getBoundingClientRect();
    const button = el.querySelector('a')!;
    const link = button.getBoundingClientRect();
    const icon = el.querySelector('button svg')!.getBoundingClientRect();
    return {
      left: link.left - bounds.left,
      bottom: bounds.bottom - link.bottom,
      top: icon.top - bounds.top,
      right: bounds.right - icon.right,
      pill:
        parseFloat(getComputedStyle(button).borderRadius) >= link.height / 2,
    };
  });
  expect(geometry).toEqual({
    left: 12,
    bottom: 12,
    top: 12,
    right: 12,
    pill: true,
  });
  const capture = async (state: string) => {
    await testInfo.attach(`whats-new-${state}-1440.png`, {
      body: await page.screenshot({ animations: 'disabled' }),
      contentType: 'image/png',
    });
  };
  const colors = () =>
    card.evaluate(el => {
      const ctx = document.createElement('canvas').getContext('2d')!;
      return ['img + div', 'a'].map(selector => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = getComputedStyle(
          el.querySelector(selector)!
        ).backgroundColor;
        ctx.fillRect(0, 0, 1, 1);
        const [red, , , alpha] = ctx.getImageData(0, 0, 1, 1).data;
        return [red, Math.round((alpha * 100) / 255)];
      });
    });
  await expect.poll(colors).toEqual([
    [0, 45],
    [255, 15],
  ]);
  await capture('rest');
  await card.hover();
  await expect.poll(colors).toEqual([
    [0, 32],
    [255, 24],
  ]);
  await capture('hover');
  await close.hover();
  await expect(close).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await page.mouse.move(0, 0);
  await expect.poll(colors).toEqual([
    [0, 45],
    [255, 15],
  ]);
  const atRest = await close.evaluate(el => getComputedStyle(el).boxShadow);
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await expect(close).not.toHaveCSS('box-shadow', atRest);
  await expect.poll(colors).toEqual([
    [0, 32],
    [255, 24],
  ]);
  await page.keyboard.press('Tab');
  await expect(pill).toBeFocused();
  await expect.poll(colors).toEqual([
    [0, 32],
    [255, 24],
  ]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(pill).toHaveCSS('transition-duration', '0s');
  await expect(card.locator('img + div')).toHaveCSS(
    'transition-duration',
    '0s'
  );
});

test.describe('high-density sidebar image', () => {
  test.use({ deviceScaleFactor: 2 });

  test('requests a card-sized image at 2x', async ({ page }) => {
    const path = '/images/changelog/pricing-signup-plan-v2.webp';
    const requested: string[] = [];
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.pathname === path)
        requested.push(url.searchParams.get('w') ?? 'original');
    });
    await page.goto(
      '/iframe.html?id=shell-sidebardockcards--long-content-whats-new&viewMode=story'
    );
    const image = page
      .getByRole('region', { name: 'What’s new' })
      .locator('img');
    await image.evaluate(img => (img as HTMLImageElement).decode());
    // 640 is the first configured candidate at or above 256 × 2.
    expect(requested).toEqual(['640']);
  });
});

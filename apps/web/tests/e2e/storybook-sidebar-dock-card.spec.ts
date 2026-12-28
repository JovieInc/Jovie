import { expect, test } from '@playwright/test';
import { configureShellNavigation } from './utils/shell-navigation';

configureShellNavigation();
test.use({ colorScheme: 'dark' });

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
      await expect(card.locator('img')).toHaveAttribute(
        'src',
        story === 'whats-new'
          ? /\/images\/changelog\/sidebar-announcement\.webp(\?|$)/
          : /\/images\/changelog\/pricing-signup-plan-v2\.webp(\?|$)/
      );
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

import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, test } from '@playwright/test';

async function tabTo(page: Page, target: Locator) {
  for (let index = 0; index < 30; index++) {
    if (await target.evaluate(element => element === document.activeElement)) {
      break;
    }
    await page.keyboard.press('Tab');
  }
  await expect(target).toBeFocused();
}

const initialTaskIds = Array.from({ length: 100 }, (_, index) => index + 1);
const todoTaskIds = Array.from({ length: 50 }, (_, index) => 2 + 4 * index);

for (const width of [1280, 390]) {
  for (const theme of ['light', 'dark']) {
    test(`Tasks status filters exact rows by keyboard (${width}px, ${theme})`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
      await page.route(
        url => !['localhost', '127.0.0.1'].includes(url.hostname),
        route => route.abort()
      );
      await page.addInitScript(value => {
        localStorage.setItem('jovie-theme-storybook', value);
        localStorage.setItem('jovie-dashboard-tasks-view-mode', 'list');
      }, theme);
      await page.goto(
        '/iframe.html?id=features-dashboard-tasks-taskspageclient--keyboard-status-filter&viewMode=story'
      );
      await expect(page.locator('html')).toHaveClass(
        new RegExp(`\\b${theme}\\b`)
      );
      const renderedIds = () =>
        page
          .getByTestId('task-list-pane')
          .getByText(/^Filter proof task \d+$/, { exact: true })
          .evaluateAll(elements =>
            elements
              .map(element => Number(element.textContent?.split(' ').at(-1)))
              .sort((left, right) => left - right)
          );
      await expect.poll(renderedIds).toEqual(initialTaskIds);
      const trigger = page.getByRole('button', { name: 'Filter', exact: true });
      const dialog = page.getByRole('dialog', { name: 'Filter', exact: true });
      const status = dialog.getByRole('button', { name: /^Status/ });
      const search = dialog.getByRole('textbox', {
        name: 'Search statuses...',
      });
      await tabTo(page, trigger);
      await page.screenshot({
        path: testInfo.outputPath('tasks-filter-before.png'),
      });
      await page.keyboard.press('Enter');
      await expect(dialog).toHaveAttribute('aria-modal', 'true');
      await tabTo(page, status);
      await page.keyboard.press('Enter');
      await expect(search).toBeFocused();
      await page.keyboard.type('missing option');
      await expect(dialog.getByText('No options found')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(search).toBeFocused();
      await expect(search).toHaveValue('');
      await page.keyboard.press('Shift+Tab');
      await expect(dialog.getByRole('button', { name: 'Back' })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(status).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(search).toBeFocused();
      await page.keyboard.type('Todo');
      await page.keyboard.press('ArrowDown');
      const todo = dialog.getByRole('checkbox', { name: 'Todo', exact: true });
      await expect(todo).toBeFocused();
      await page.keyboard.press('Space');
      await expect(todo).toBeChecked();
      await expect.poll(renderedIds).toEqual(todoTaskIds);
      const geometry = await dialog.evaluate(element => ({
        width: element.clientWidth,
        scrollWidth: element.scrollWidth,
      }));
      expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.width + 1);
      await testInfo.attach('filter-width.json', {
        body: JSON.stringify(geometry),
        contentType: 'application/json',
      });
      await page.screenshot({
        path: testInfo.outputPath('tasks-filter-selected.png'),
      });
      const axe = await new AxeBuilder({ page })
        .include('[role="dialog"][aria-modal="true"]')
        .analyze();
      expect(
        axe.violations.map(({ id, nodes }) => ({
          id,
          targets: nodes.map(node => node.target),
        }))
      ).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();
      await page.keyboard.press('Enter');
      await tabTo(
        page,
        dialog.getByRole('button', { name: 'Clear All Filters' })
      );
      await page.keyboard.press('Enter');
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();
      await expect.poll(renderedIds).toEqual(initialTaskIds);
    });
  }
}

test('closing a table filter restores its trigger without changing selection', async ({
  page,
}, testInfo) => {
  await page.goto(
    '/iframe.html?id=molecules-filters-tablefilterdropdown--keyboard-focus&viewMode=story'
  );
  const trigger = page.getByRole('button', { name: 'Filter', exact: true });
  await trigger.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.screenshot({ path: testInfo.outputPath('after-escape.png') });
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-pressed', 'true');
  await trigger.press('Enter');
  await expect(page.getByRole('button', { name: /^Status/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('textbox', { name: 'Search Status' })
  ).toBeFocused();
  await expect(page.getByRole('checkbox', { name: /^Active/ })).toBeChecked();
});

test('Audience persists two keyboard segment picks across the route prop round-trip', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.route(
    url => !['localhost', '127.0.0.1'].includes(url.hostname),
    route => route.abort()
  );
  await page.goto(
    '/iframe.html?id=dashboard-organisms-dashboardaudienceclient--keyboard-segments&viewMode=story'
  );
  const filter = page.getByRole('button', { name: 'Filter', exact: true });
  await expect(filter).toBeVisible();
  const dialog = page.getByRole('dialog', { name: 'Filter Audience' });
  const segments = dialog.getByRole('button', { name: /^Segments/ });
  const search = dialog.getByRole('textbox', { name: 'Search segments...' });
  async function openSegments() {
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await tabTo(page, segments);
    await page.keyboard.press('Enter');
    await expect(search).toBeFocused();
  }

  await tabTo(page, filter);
  await openSegments();
  const highIntent = dialog.getByRole('checkbox', { name: 'High Intent' });
  const returning = dialog.getByRole('checkbox', { name: 'Returning' });
  await page.keyboard.type('high');
  await page.keyboard.press('ArrowDown');
  await expect(highIntent).toBeFocused();
  await page.keyboard.press('Space');
  await expect(highIntent).toBeChecked();
  await page.keyboard.press('ArrowUp');
  await expect(search).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(search).toHaveValue('');
  await page.keyboard.type('return');
  await page.keyboard.press('ArrowDown');
  await expect(returning).toBeFocused();
  await page.keyboard.press('Space');
  await expect(returning).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(filter).toBeFocused();
  await openSegments();
  await expect(highIntent).toBeChecked();
  await expect(returning).toBeChecked();
  await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(filter).toBeFocused();
  await page.keyboard.press('Enter');
  await tabTo(page, dialog.getByRole('button', { name: 'Clear All Filters' }));
  await page.keyboard.press('Enter');
  await expect(filter).toBeFocused();
  await expect(filter).toHaveAttribute('aria-pressed', 'false');
  await openSegments();
  await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(0);
});

test.describe('narrow viewport with reduced motion', () => {
  test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });

  test('the last release pill returns focus to the surviving trigger', async ({
    page,
  }, testInfo) => {
    await page.goto(
      '/iframe.html?id=dashboard-releases-releasefilterdropdown--keyboard-focus&viewMode=story'
    );
    await page.evaluate(() => {
      document.documentElement.dir = 'rtl';
    });
    const trigger = page.getByRole('button', { name: /^Filter Releases/ });
    const groups = ['Release Type', 'Popularity', 'Label'];
    const getClearButton = (group: string) =>
      page.getByRole('button', { name: `Clear ${group} filter` });
    await expect(trigger).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('narrow-active-pills.png'),
    });
    for (const group of groups) {
      await expect(getClearButton(group)).toBeInViewport({ ratio: 1 });
    }
    const scrollBefore = await page.evaluate(() => [
      window.scrollX,
      window.scrollY,
    ]);
    for (const group of groups) {
      await getClearButton(group).press('Space');
      await expect(trigger).toBeFocused();
      await expect(trigger).toBeInViewport({ ratio: 1 });
      expect(
        await page.evaluate(() => [window.scrollX, window.scrollY])
      ).toEqual(scrollBefore);
    }
    await expect(trigger).toHaveAccessibleName('Filter Releases');
    await trigger.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toBeHidden();
    await expect(trigger).toBeFocused();
    await page.screenshot({
      path: testInfo.outputPath('narrow-after-clear.png'),
    });
  });
});

test('clearing all table filters closes the menu and restores its trigger', async ({
  page,
}, testInfo) => {
  await page.goto(
    '/iframe.html?id=molecules-filters-tablefilterdropdown--keyboard-focus&viewMode=story'
  );
  const trigger = page.getByRole('button', { name: 'Filter', exact: true });
  await trigger.press('Enter');
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('button', { name: 'Clear All Filters' })
  ).toBeFocused();
  await page.keyboard.press('Enter');
  await page.screenshot({ path: testInfo.outputPath('after-clear-all.png') });
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-pressed', 'false');
});

test('clearing each release filter pill preserves a usable focus target', async ({
  page,
}, testInfo) => {
  await page.goto(
    '/iframe.html?id=dashboard-releases-releasefilterdropdown--keyboard-focus&viewMode=story'
  );
  const trigger = page.getByRole('button', { name: /^Filter Releases/ });
  for (const group of ['Release Type', 'Popularity', 'Label']) {
    const clear = page.getByRole('button', { name: `Clear ${group} filter` });
    await clear.press('Enter');
    await expect(clear).toHaveCount(0);
    await page.screenshot({
      path: testInfo.outputPath(
        `after-clear-${group.replaceAll(' ', '-')}.png`
      ),
    });
    await expect(trigger).toBeFocused();
  }
  await expect(trigger).toHaveAccessibleName('Filter Releases');
  await trigger.press('Enter');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

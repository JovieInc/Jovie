import { expect, type Page, test } from '@playwright/test';

const story =
  '/iframe.html?id=features-dashboard-tasks-tasksinshell--eighty-open&viewMode=story&globals=theme:dark';
const action = '[aria-label="Open Task Actions"]';

async function capture(page: Page, name: string) {
  await test.info().attach(name, {
    body: await page.screenshot({ animations: 'disabled' }),
    contentType: 'image/png',
  });
}

test.use({ colorScheme: 'dark' });

for (const width of [1440, 3440]) {
  test(`only the active Tasks rail row reveals its overflow at ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 1440 });
    await page.goto(story);
    const rail = page.getByTestId('tasks-contextual-index');
    const rows = rail.getByTestId(/^task-line-row-/);
    const actions = rows.locator(action);
    const detail = page
      .getByTestId('task-document-scroll-region')
      .locator(action);
    await expect(detail).toHaveCSS('opacity', '1');
    await expect(rows.nth(1)).toBeVisible();
    const boxes = () =>
      rows.evaluateAll(nodes =>
        nodes.map(row => row.getBoundingClientRect().toJSON())
      );
    const initial = await boxes();
    const expectOnly = async (index = -1) => {
      await expect
        .poll(() =>
          actions.evaluateAll(nodes =>
            nodes.map(node => getComputedStyle(node).opacity)
          )
        )
        .toEqual(initial.map((_, i) => (i === index ? '1' : '0')));
      expect(await boxes()).toEqual(initial);
      await expect(detail).toHaveCSS('opacity', '1');
    };

    await rail.hover({ position: { x: 2, y: 2 } });
    await expectOnly();
    await capture(page, `${width}-closed`);
    await rows.first().hover();
    await expectOnly(0);
    await capture(page, `${width}-hover`);
    await rows.nth(1).hover();
    await expectOnly(1);
    await detail.hover();
    await expectOnly();

    const first = rows.first().getByRole('button').first();
    await first.click();
    await rows.nth(1).hover();
    await expectOnly(1);
    await detail.hover();
    await expectOnly();
    await actions.first().focus();
    await page.keyboard.press('Shift+Tab');
    await expect(first).toBeFocused();
    await expectOnly(0);
    await capture(page, `${width}-keyboard`);
    for (const index of [0, 1]) {
      await page.keyboard.press('Tab');
      const trigger = actions.nth(index);
      await expect(trigger).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('menu')).toBeVisible();
      await expectOnly(index);
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
      await expectOnly(index);
      if (index === 0) {
        await page.keyboard.press('Tab');
        await expect(rows.nth(1).getByRole('button').first()).toBeFocused();
        await expectOnly(1);
      }
    }
  });
}

test.describe('touch Tasks list', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('exposes the menu without hover and keeps its 44px target', async ({
    page,
  }) => {
    await page.goto(story);
    const trigger = page
      .getByTestId(/^task-line-row-/)
      .locator(action)
      .first();
    await expect(trigger).toHaveCSS('opacity', '1');
    expect(
      await trigger.evaluate(node => {
        const hit = getComputedStyle(node, '::before');
        return [hit.width, hit.height];
      })
    ).toEqual(['44px', '44px']);
    expect(
      await trigger.evaluate(node => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return [-21, 21].every(dx =>
          [-21, 21].every(dy =>
            node.contains(
              document.elementFromPoint(x + width / 2 + dx, y + height / 2 + dy)
            )
          )
        );
      })
    ).toBe(true);
    await capture(page, '390-touch');
    await trigger.tap();
    await expect(page.getByRole('menu')).toBeVisible();
    await capture(page, '390-menu');
  });
});

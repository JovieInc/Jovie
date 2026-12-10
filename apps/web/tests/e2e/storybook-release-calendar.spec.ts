import { expect, test } from '@playwright/test';

const states =
  '/iframe.html?viewMode=story&id=features-releases-releasecalendar-states';

for (const width of [390, 1280]) {
  test(`empty calendar can be reached and scrolled by keyboard at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${states}--empty-plan`);

    const calendar = page.getByTestId('release-calendar');
    await expect(
      calendar.getByTestId(/^release-tour-date-/).first()
    ).toBeVisible();
    await expect(calendar.getByRole('button')).toHaveCount(0);
    const contentWidth = await calendar.evaluate(
      element => element.scrollWidth
    );
    expect(contentWidth).toBeGreaterThan(
      await calendar.evaluate(element => element.clientWidth)
    );
    await expect(calendar).toHaveAccessibleName('Release calendar');
    const restingShadow = await calendar.evaluate(
      element => getComputedStyle(element).boxShadow
    );

    for (let step = 0; step < 10; step++) {
      await page.keyboard.press('Tab');
      if (
        await calendar.evaluate(element => element === document.activeElement)
      ) {
        break;
      }
    }
    await expect(calendar).toBeFocused();
    await expect(calendar.and(page.locator(':focus-visible'))).toHaveCount(1);
    await expect(calendar).not.toHaveCSS('box-shadow', restingShadow);
    await page.keyboard.press('ArrowRight');
    await expect
      .poll(() => calendar.evaluate(element => element.scrollLeft))
      .toBeGreaterThan(0);

    await page.setViewportSize({ width: contentWidth + 80, height: 900 });
    await expect(calendar).not.toHaveAttribute('tabindex');
    await page.setViewportSize({ width, height: 900 });
    await expect(calendar).toHaveAttribute('tabindex', '0');
  });
}

test('populated calendar leaves tab order to its moment buttons', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    '/iframe.html?viewMode=story&id=features-releases-releasecalendar--full-plan'
  );

  const calendar = page.getByTestId('release-calendar');
  await expect(calendar.getByRole('button').first()).toBeVisible();
  await expect(calendar).not.toHaveAttribute('tabindex');
});

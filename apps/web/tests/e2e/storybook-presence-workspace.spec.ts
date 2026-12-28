import { expect, test } from '@playwright/test';

test('uses all the table space beside the rail and keeps a large suggestion queue scrollable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 2560, height: 800 });
  await page.goto(
    '/iframe.html?id=presence-profilespublicsources--many-suggested-profiles&viewMode=story'
  );
  const workspace = page.getByTestId('profiles-workspace');
  const table = workspace.getByRole('table');
  const firstRow = table.locator('tbody tr').first();
  await firstRow.click();
  await expect(firstRow).toHaveAttribute('aria-selected', 'true');
  await expect(
    page.getByLabel('Presence details', { exact: true })
  ).toBeVisible();

  await expect
    .poll(() =>
      table.evaluate(element => {
        const workspace = element.closest('[data-testid="profiles-workspace"]');
        return Math.abs(
          (workspace?.clientWidth ?? 0) - element.getBoundingClientRect().width
        );
      })
    )
    .toBeLessThanOrEqual(1);

  await workspace
    .getByRole('button', { name: 'Review Suggestions (24)' })
    .click();
  const queue = page.getByTestId('suggested-connections-review').locator('..');
  await expect(queue).toBeVisible();
  const bounds = await queue.evaluate(element => {
    const panel = element.parentElement!;
    return {
      queue: element.clientHeight,
      queueContent: element.scrollHeight,
      panel: panel.clientHeight,
      documentOverflow: document.documentElement.scrollWidth - innerWidth,
    };
  });
  expect(bounds.queueContent).toBeGreaterThan(bounds.queue);
  expect(bounds.queue).toBeLessThanOrEqual(bounds.panel / 2 + 1);
  expect(bounds.documentOverflow).toBeLessThanOrEqual(0);
  await expect(firstRow).toHaveAttribute('aria-selected', 'true');
  const scrollContainer = table.locator('..');
  await scrollContainer.evaluate(element => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(table.locator('tbody tr').last()).toBeInViewport({ ratio: 1 });
  await queue.evaluate(element => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(
    queue.getByTestId('suggested-connection-row').last()
  ).toBeInViewport();
  await expect(
    page.getByLabel('Presence details', { exact: true })
  ).toBeVisible();

  await workspace.getByRole('button', { name: 'Close Suggestions' }).click();
  await workspace.getByRole('button', { name: 'Add Profile Or Site' }).click();
  await page
    .getByRole('complementary', { name: 'Add Profile Or Site' })
    .getByRole('button', { name: /Review Suggestions/ })
    .click();
  await expect(page.getByTestId('suggested-connections-review')).toBeFocused();
});

test('edits the Jovie contact in place and shows a fix action for observed contacts', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(
    '/iframe.html?id=presence-profilespublicsources--combined-identity-actions-and-review&viewMode=story'
  );
  const workspace = page.getByTestId('profiles-workspace');
  const details = page.getByRole('complementary', { name: 'Presence details' });
  await workspace.getByRole('button', { name: 'Edit Jovie Profile' }).click();
  // Fields read as plain values; each one opens its own editor in place.
  await details.getByRole('button', { name: /^Edit Bio:/ }).click();
  await expect(details.getByRole('textbox', { name: 'Edit Bio' })).toHaveValue(
    'Artist and producer.'
  );
  await details.getByRole('button', { name: /^Edit Display Name:/ }).click();
  await expect(
    details.getByRole('textbox', { name: 'Edit Display Name' })
  ).toBeEditable();
  await expect(
    details.getByRole('button', { name: 'Fix With Jovie' })
  ).toHaveCount(0);

  await workspace.getByRole('row', { name: /SoundCloud/ }).click();
  await expect(
    details.getByRole('button', { name: 'Fix With Jovie' })
  ).toBeVisible();
  await expect(details.getByRole('textbox')).toHaveCount(0);
});

for (const width of [320, 390, 1440]) {
  test(`shows suggested names and errors in full at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(
      '/iframe.html?id=presence-profilespublicsources--suggested-names-in-full&viewMode=story'
    );
    await page.getByRole('button', { name: 'Review Suggestions (3)' }).click();
    const row = page.getByTestId('suggested-connection-row').first();
    await expect(row).toContainText('Apple Music');
    await expect(row).toContainText('Ivo Lindqvist');

    const add = row.getByRole('button', { name: 'Add' });
    const notMe = row.getByRole('button', { name: 'Not me' });
    await add.focus();
    await page.keyboard.press('Tab');
    await expect(notMe).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(add).toBeFocused();
    await page.keyboard.press('Enter');
    const alert = row.getByRole('alert');
    await expect(alert).toHaveText('Could not add. Try again.');
    await alert.evaluate(node => {
      node.textContent =
        'This profile could not be added because the service did not answer in time. Wait a moment, then try adding it again.';
    });

    const clipped = await page
      .getByTestId('suggested-connection-row')
      .evaluateAll(rows =>
        rows.flatMap(element =>
          [element, ...element.querySelectorAll('span')]
            .filter(node => node.scrollWidth > node.clientWidth + 1)
            .filter(node => getComputedStyle(node).display !== 'inline')
            .map(node => node.textContent)
        )
      );
    expect(clipped).toEqual([]);

    const name = await row.getByText('Ivo Lindqvist').boundingBox();
    const button = await add.boundingBox();
    if (width < 640)
      expect(button!.y).toBeGreaterThanOrEqual(name!.y + name!.height);
    else expect(button!.x).toBeGreaterThan(name!.x + name!.width);
  });
}

for (const { name, size, touch } of [
  { name: 'mouse', size: { width: 1440, height: 900 }, touch: false },
  { name: 'touch', size: { width: 1366, height: 1024 }, touch: true },
]) {
  test.describe(`suggested matches on a wide ${name} screen`, () => {
    test.use({ viewport: size, hasTouch: touch });

    test('shows both decisions at rest and the name beside its icon', async ({
      page,
    }) => {
      await page.goto(
        '/iframe.html?id=dashboard-profilecontactsidebar-suggesteddspmatches--measured-zero-before-visible-cap&viewMode=story'
      );
      const row = page
        .getByTestId('suggested-dsp-matches')
        .getByRole('listitem')
        .first();
      await expect(row).toBeVisible();
      const { opacities, gap } = await row.evaluate(element => {
        const opacities = [
          ...element.querySelectorAll('button[aria-label]'),
        ].map(button => {
          let opacity = 1;
          for (
            let node: Element | null = button;
            node && node !== element;
            node = node.parentElement
          )
            opacity *= Number(getComputedStyle(node).opacity);
          return opacity;
        });
        const name = document.createRange();
        name.selectNodeContents(element.querySelector('span.truncate')!);
        return {
          opacities,
          gap:
            name.getBoundingClientRect().left -
            element.querySelector('svg')!.getBoundingClientRect().right,
        };
      });
      expect(opacities).toEqual([1, 1]);
      expect(gap).toBeLessThanOrEqual(12);
    });
  });
}

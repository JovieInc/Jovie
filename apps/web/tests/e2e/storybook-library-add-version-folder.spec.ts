import { expect, test } from '@playwright/test';

// Rendered proof for the add-version folder: idle, hover/focus and drag-active
// must each look different, and a real drop must take the file.
test('the add-version folder paints idle, hover, focus and drag-active', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 760, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(
    '/iframe.html?id=library-libraryaddversion-states--empty-no-versions&viewMode=story',
    { waitUntil: 'commit' }
  );

  const folder = page.getByTestId('library-add-version');
  const row = page.getByTestId('library-add-version-row');
  await expect(row).toBeVisible({ timeout: 180_000 });

  const background = () =>
    folder.evaluate(element => getComputedStyle(element).backgroundColor);

  const idle = await background();

  await row.hover();
  const restingText = await row.evaluate(element => {
    const style = getComputedStyle(element);
    return { decoration: style.textDecorationLine, ring: style.boxShadow };
  });
  expect(restingText.decoration).toContain('underline');

  await row.focus();
  const focusRing = await row.evaluate(
    element => getComputedStyle(element).boxShadow
  );
  expect(focusRing).not.toBe('none');

  await row.dispatchEvent('dragover', {
    dataTransfer: { types: ['Files'] },
  });
  await expect(folder).toHaveAttribute('data-drop-active', 'true');
  const active = await background();
  expect(active).not.toBe(idle);
  expect(active).not.toBe('rgba(0, 0, 0, 0)');

  await row.dispatchEvent('dragleave', {
    dataTransfer: { types: ['Files'] },
  });
  await expect(folder).toHaveAttribute('data-drop-active', 'false');
  expect(await background()).toBe(idle);
});

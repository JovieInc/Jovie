import { expect, type Page } from '@playwright/test';
export function getVisibleTaskTitleEditor(page: Page) {
  return page.getByLabel('Task title').first();
}

export async function editTaskAndSetPriority(page: Page, editedTitle: string) {
  const titleEditor = getVisibleTaskTitleEditor(page);
  const body = page.getByRole('textbox', { name: 'Task Description' });
  for (const field of [titleEditor, body]) {
    await expect(field).toHaveAttribute(
      'contenteditable',
      /^(true|plaintext-only)$/
    );
    await field.click();
    await expect(field).toHaveCSS('box-shadow', 'none');
    await expect(field).toHaveCSS('outline-style', 'none');
    await expect(field).toHaveCSS('border-width', '0px');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(field).toBeFocused();
    await expect(field).not.toHaveCSS('border-radius', '0px');
    await expect(field).not.toHaveCSS('box-shadow', 'none');
  }
  await titleEditor.fill(editedTitle);

  await page
    .getByTestId('task-document-pane')
    .getByRole('button', { name: 'Open Task Actions' })
    .click();
  await page.getByRole('menuitem', { name: 'Priority' }).hover();
  await page.getByRole('menuitem', { name: 'Urgent' }).click();
}

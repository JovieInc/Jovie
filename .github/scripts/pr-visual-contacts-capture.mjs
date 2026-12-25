/** Prove the actual populated Contacts table and selected detail rail.
 * Uses the existing reserved screen-cert fixture served by the real app API;
 * this never intercepts a response or edits/saves a contact.
 */
export const CONTACTS_CAPTURE_ROUTE = '/app/contacts';

/** Read actual row boxes, including skeletons; spacers are not data rows. */
export async function measurePrimaryPeopleRows(table, timeout = 30_000) {
  await table.waitFor({ state: 'visible', timeout });
  if ((await table.getAttribute('data-table-row-mode')) !== 'list')
    throw new Error('Primary people table did not select its list row mode');
  const rows = table.locator('tbody tr.system-b-table-row-height');
  await rows.first().waitFor({ state: 'visible', timeout });
  const rowHeights = await rows.evaluateAll(elements =>
    elements.map(element => element.getBoundingClientRect().height)
  );
  if (
    !rowHeights.length ||
    rowHeights.some(
      height => !Number.isFinite(height) || Math.abs(height - 44) > 1
    )
  )
    throw new Error('Primary people rows did not render at 44px');
  return { rowMode: 'list', rowHeights };
}

export async function prepareContactsCapture(page, { timeout = 30_000 } = {}) {
  const visible = locator => locator.filter({ visible: true }).first();
  await visible(page.getByTestId('contacts-workspace')).waitFor({
    state: 'visible',
    timeout,
  });
  const table = visible(page.getByTestId('contacts-table'));
  await table.waitFor({ state: 'visible', timeout });
  await visible(
    table
      .getByTestId('contacts-toolbar-count')
      .filter({ hasText: /^[1-9]\d* contacts?$/ })
  ).waitFor({ state: 'visible', timeout });
  const geometry = await measurePrimaryPeopleRows(
    table.getByRole('table'),
    timeout
  );
  const row = table
    .getByRole('row')
    .filter({ has: page.getByRole('cell') })
    .first();
  const identity = row
    .locator('[data-table-person-cell] .system-b-table-primary-text')
    .first();
  await identity.waitFor({ state: 'visible', timeout });
  const selectedContact = (await identity.innerText()).trim();
  if (!selectedContact)
    throw new Error(
      'Contacts coverage unavailable: populated contact identity missing'
    );
  // Rows can paint before ContactsTable's effect registers the panel.
  // Wait for that client mount so selection survives the first render.
  await page
    .locator('[aria-label="Contact details"][data-rail-phase="closed"]')
    .first()
    .waitFor({ state: 'attached', timeout });
  await row.click({ timeout });
  const header = visible(page.getByTestId('contact-detail-entity-header'));
  await header.waitFor({ state: 'visible', timeout });
  await header
    .getByText(selectedContact, { exact: true })
    .first()
    .waitFor({ state: 'visible', timeout });
  // A visible header can still be clipped by the rail's opening animation.
  await visible(
    page.locator('[aria-label="Contact details"][data-rail-phase="open"]')
  ).waitFor({ state: 'visible', timeout });
  return { state: 'contacts-selected-detail', selectedContact, ...geometry };
}

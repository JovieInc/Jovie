import { setTimeout as delay } from 'node:timers/promises';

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
  const rowSelector = 'tbody tr.system-b-table-row-height';
  await table
    .locator(rowSelector)
    .first()
    .waitFor({ state: 'visible', timeout });

  const deadline = performance.now() + timeout;
  const followsRowContract = height =>
    Number.isFinite(height) && Math.abs(height - 44) <= 1;
  do {
    // Resolve the table and read its rows in one browser call. The shell can
    // replace the rendered table between the visibility check and this read.
    const rowHeights = await table.evaluate(
      (element, selector) =>
        Array.from(
          element.querySelectorAll(selector),
          row => row.getBoundingClientRect().height
        ),
      rowSelector,
      { timeout: Math.max(1, deadline - performance.now()) }
    );
    if (rowHeights.length && rowHeights.every(followsRowContract))
      return { rowMode: 'list', rowHeights };
    if (rowHeights.some(height => height !== 0 && !followsRowContract(height)))
      break;

    // Empty or zero-height boxes are not rendered evidence. Re-resolve the
    // live table, with the same bound, before checking its geometry again.
    const remaining = deadline - performance.now();
    if (remaining > 0) await delay(Math.min(50, remaining));
  } while (performance.now() < deadline);
  throw new Error('Primary people rows did not render at 44px');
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

/** Prove the actual populated Contacts table and selected detail rail.
 * Uses the existing reserved screen-cert fixture served by the real app API;
 * this never intercepts a response or edits/saves a contact.
 */
export const CONTACTS_CAPTURE_ROUTE = '/app/contacts';

export const PRIMARY_PEOPLE_ROW_HEIGHT = 40;

function isPrimaryPeopleRowMode(mode) {
  return mode === 'compact';
}

export function hasPrimaryPeopleRowGeometry(
  mode,
  heights,
  viewport = 'desktop'
) {
  return (
    isPrimaryPeopleRowMode(mode) &&
    Array.isArray(heights) &&
    heights.length > 0 &&
    heights.every(
      height =>
        Number.isFinite(height) &&
        Math.abs(
          height - (viewport === 'mobile' ? 48 : PRIMARY_PEOPLE_ROW_HEIGHT)
        ) < 1
    )
  );
}

/** Read actual row boxes, including skeletons; spacers are not data rows. */
export async function measurePrimaryPeopleRows(
  table,
  timeout = 30_000,
  viewport = 'desktop'
) {
  await table.waitFor({ state: 'visible', timeout });
  const rowMode = await table.getAttribute('data-table-row-mode');
  if (!isPrimaryPeopleRowMode(rowMode))
    throw new Error('Primary people table did not select a canonical row mode');
  const rows = table.locator('tbody tr.system-b-table-row-height');
  await rows.first().waitFor({ state: 'visible', timeout });
  const rowHeights = await rows.evaluateAll(elements =>
    elements.map(element => element.getBoundingClientRect().height)
  );
  if (!hasPrimaryPeopleRowGeometry(rowMode, rowHeights, viewport))
    throw new Error(`Primary people rows did not match the ${viewport} height`);
  return { rowMode, rowHeights };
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
    timeout,
    (page.viewportSize?.()?.width ?? 1440) < 640 ? 'mobile' : 'desktop'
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

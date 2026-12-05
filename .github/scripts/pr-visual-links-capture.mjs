/** Prove the actual Links workspace table under the authenticated app shell.
 * Uses the reserved screen-cert fixture served by loadLinksWorkspaceData;
 * this never intercepts a response or invents links client-side.
 */
export const LINKS_CAPTURE_ROUTE = '/app/links';

/** Title of the fixture row this producer selects into the inspector. */
export const LINKS_CAPTURE_SELECTED_TITLE = 'Midnight City';

export async function prepareLinksCapture(page, { timeout = 30_000 } = {}) {
  const visible = locator => locator.filter({ visible: true }).first();
  await visible(page.getByTestId('links-page')).waitFor({
    state: 'visible',
    timeout,
  });
  const workspace = visible(page.getByTestId('links-workspace'));
  await workspace.waitFor({ state: 'visible', timeout });
  const table = visible(page.getByRole('table', { name: 'Links' }));
  await table.waitFor({ state: 'visible', timeout });
  const row = workspace
    .getByTestId('links-row-release-screen-cert-1')
    .or(
      table.getByRole('row').filter({ hasText: LINKS_CAPTURE_SELECTED_TITLE })
    )
    .first();
  await row.waitFor({ state: 'visible', timeout });
  await row.click({ timeout });
  const inspector = visible(page.getByTestId('links-inspector'));
  await inspector.waitFor({ state: 'visible', timeout });
  await inspector
    .getByRole('tab', { name: 'Page' })
    .waitFor({ state: 'visible', timeout });
  await inspector
    .getByRole('tab', { name: 'Destinations' })
    .waitFor({ state: 'visible', timeout });
  await inspector
    .getByRole('tab', { name: 'Where To Share' })
    .waitFor({ state: 'visible', timeout });
  return {
    state: 'links-inspector-tabs',
    selectedLink: LINKS_CAPTURE_SELECTED_TITLE,
    presentationOnly: true,
  };
}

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
  await row.getByText(LINKS_CAPTURE_SELECTED_TITLE, { exact: true }).click({
    timeout,
  });
  const inspector = visible(page.getByTestId('links-inspector'));
  await inspector.waitFor({ state: 'visible', timeout });
  const overview = inspector.getByRole('tab', { name: 'Overview' });
  await overview.waitFor({ state: 'visible', timeout });
  const stats = inspector.getByTestId('entity-rail-stat-row');
  await stats
    .getByText('17', { exact: true })
    .waitFor({ state: 'visible', timeout });
  await stats.getByText('Last 7 days').waitFor({ state: 'visible', timeout });
  if ((await stats.getByTestId('stat-tile-value').count()) !== 3)
    throw new Error('Selected Links inspector must show exactly three stats');
  await inspector.getByRole('tab', { name: 'Destinations' }).click({ timeout });
  await inspector
    .getByTitle('https://open.spotify.com/album/screen-cert-midnight')
    .waitFor({ state: 'visible', timeout });
  await inspector
    .getByRole('tab', { name: 'Share', exact: true })
    .click({ timeout });
  for (const name of ['Copy Tracked Link', 'Copy Link', 'Copy With UTM']) {
    await inspector
      .getByRole('button', { name, exact: true })
      .waitFor({ state: 'visible', timeout });
  }
  await inspector.getByRole('tab', { name: 'Activity' }).click({ timeout });
  await inspector
    .getByText(/no activity/i)
    .waitFor({ state: 'visible', timeout });
  await overview.click({ timeout });
  return {
    state: 'links-inspector-tabs',
    selectedLink: LINKS_CAPTURE_SELECTED_TITLE,
    presentationOnly: true,
  };
}

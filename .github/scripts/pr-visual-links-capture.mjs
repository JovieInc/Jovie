/** Prove the actual Links workspace table under the authenticated app shell.
 * Uses the reserved screen-cert fixture served by loadLinksWorkspaceData;
 * this never intercepts a response or invents links client-side.
 */
export const LINKS_CAPTURE_ROUTE = '/app/links';

/** Title of the fixture row this producer selects into the inspector. */
export const LINKS_CAPTURE_SELECTED_TITLE = 'Midnight City';

/**
 * Switch a rail tab and prove the panel behind it actually rendered.
 *
 * A tab activation can be swallowed while the rail finishes hydrating its tab
 * strip (2f3e8e7b measured the first activation lost and the second opening the
 * same panel), so a single click is not evidence that the state changed. Each
 * attempt still requires the clicked tab to be selected and its panel content
 * to become visible; only a lost click is retried.
 */
async function activateTab({ inspector, name, panel, timeout }) {
  const tab = inspector.getByRole('tab', { name, exact: true });
  const selected = inspector.getByRole('tab', {
    name,
    exact: true,
    selected: true,
  });
  await tab.waitFor({ state: 'visible', timeout }).catch(async error => {
    const present = await inspector
      .getByRole('tab')
      .allInnerTexts()
      .catch(() => []);
    throw new Error(
      `${error.message} [tab "${name}" never became visible; tabs present: ${JSON.stringify(present)}]`
    );
  });
  const deadline = Date.now() + timeout;
  for (;;) {
    await tab.click({ timeout });
    try {
      await selected.waitFor({
        state: 'visible',
        timeout: Math.min(5_000, Math.max(1_000, deadline - Date.now())),
      });
      await panel.waitFor({
        state: 'visible',
        timeout: Math.min(5_000, Math.max(1_000, deadline - Date.now())),
      });
      return;
    } catch (error) {
      if (Date.now() >= deadline) throw error;
    }
  }
}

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
  const overviewPanel = inspector.getByTestId('entity-rail-overview');
  await activateTab({
    inspector,
    name: 'Overview',
    panel: overviewPanel,
    timeout,
  });
  const stats = inspector.getByTestId('entity-rail-stat-row');
  await stats
    .getByText('17', { exact: true })
    .waitFor({ state: 'visible', timeout });
  await stats.getByText('Last 7 days').waitFor({ state: 'visible', timeout });
  const statCount = await stats.getByTestId('stat-tile-value').count();
  if (statCount !== 3)
    throw new Error(
      `Selected Links inspector must show exactly three stats (found ${statCount}: ${JSON.stringify(await stats.innerText().catch(() => ''))})`
    );
  await activateTab({
    inspector,
    name: 'Destinations',
    panel: inspector.getByTitle(
      'https://open.spotify.com/album/screen-cert-midnight'
    ),
    timeout,
  });
  await activateTab({
    inspector,
    name: 'Share',
    panel: inspector.getByRole('button', {
      name: 'Copy Tracked Link',
      exact: true,
    }),
    timeout,
  });
  for (const name of ['Copy Tracked Link', 'Copy Link', 'Copy With UTM']) {
    await inspector
      .getByRole('button', { name, exact: true })
      .waitFor({ state: 'visible', timeout });
  }
  await activateTab({
    inspector,
    name: 'Activity',
    panel: inspector.getByText(/no activity/i),
    timeout,
  });
  await activateTab({
    inspector,
    name: 'Overview',
    panel: overviewPanel,
    timeout,
  });
  return {
    state: 'links-inspector-tabs',
    selectedLink: LINKS_CAPTURE_SELECTED_TITLE,
    presentationOnly: true,
  };
}

const visible = locator => locator.filter({ visible: true }).first();

/**
 * Settings → Audience pixel tracking: populated Pro pixels and gated toggle.
 */
export async function prepareSettingsAudience(page, timeout) {
  const fixture = visible(page.getByTestId('settings-audience-render-fixture'));
  await fixture.waitFor({ state: 'visible', timeout });
  const configured = visible(
    fixture.getByTestId('settings-audience-pixels-configured')
  );
  await visible(
    configured.getByText('Pixel tracking', { exact: true })
  ).waitFor({ state: 'visible', timeout });
  await visible(
    configured.getByText('Facebook Conversions API', { exact: true })
  ).waitFor({ state: 'visible', timeout });
  const gated = visible(fixture.getByTestId('settings-audience-pixels-gated'));
  await visible(
    gated.getByText('Enable pixel tracking', { exact: true })
  ).waitFor({ state: 'visible', timeout });
  if (await fixture.getByText(/coming soon/i).count())
    throw new Error('Audience rendered coming-soon dead-end copy');
  return {
    state: 'settings-audience-pixels-truth',
    presentationOnly: true,
  };
}

/**
 * Settings → Integrations: usable Connect path plus deployment_setup truth.
 */
export async function prepareSettingsConnectors(page, timeout) {
  const fixture = visible(
    page.getByTestId('settings-connectors-render-fixture')
  );
  await fixture.waitFor({ state: 'visible', timeout });
  await visible(
    fixture.getByText('Connected accounts', { exact: true })
  ).waitFor({
    state: 'visible',
    timeout,
  });
  await visible(fixture.getByTestId('connector-setup-notice')).waitFor({
    state: 'visible',
    timeout,
  });
  await visible(
    fixture.getByRole('button', { name: 'Connect YouTube', exact: true })
  ).waitFor({ state: 'visible', timeout });
  if (await fixture.getByRole('button', { name: 'Connect Spotify' }).count())
    throw new Error('Setup-unavailable Spotify still offered Connect');
  if (await fixture.getByText(/coming soon/i).count())
    throw new Error('Integrations rendered coming-soon dead-end copy');
  return {
    state: 'settings-connectors-setup-truth',
    presentationOnly: true,
  };
}

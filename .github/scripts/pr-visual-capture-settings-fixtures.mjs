import { SETTINGS_AUDIENCE_CAPTURE_ROUTE } from './pr-visual-app-fixture-files.mjs';

const visible = locator => locator.filter({ visible: true }).first();

const SETTINGS_AUDIENCE_PIXEL_SETTINGS = {
  pixels: {
    facebookPixelId: '1234567890123456',
    googleMeasurementId: 'G-ABCDE12345',
    tiktokPixelId: null,
    enabled: true,
    facebookEnabled: true,
    googleEnabled: true,
    tiktokEnabled: false,
  },
  hasTokens: {
    facebook: true,
    google: true,
    tiktok: false,
  },
};

const SETTINGS_AUDIENCE_PRICE_LOCK = {
  priceLock: {
    locked: true,
    priceVersionId: 'pro-fixture-capture',
    lockedAt: '2026-10-29T00:00:00.000Z',
    month: {
      amountCents: 1200,
      currency: 'usd',
      interval: 'month',
      priceId: 'price_fixture_month',
    },
    year: null,
  },
};

const SETTINGS_AUDIENCE_PIXEL_HEALTH = {
  platforms: {
    facebook: {
      status: 'healthy',
      totalSent: 482,
      totalFailed: 0,
      lastSuccessAt: '2026-09-27T00:00:00.000Z',
    },
    google: {
      status: 'healthy',
      totalSent: 310,
      totalFailed: 0,
      lastSuccessAt: '2026-09-27T00:00:00.000Z',
    },
    tiktok: {
      status: 'inactive',
      totalSent: 0,
      totalFailed: 0,
      lastSuccessAt: null,
    },
  },
  aggregate: {
    totalEventsThisWeek: 792,
    overallSuccessRate: 100,
  },
};

/**
 * Signed-out render fixtures still mount billing/pixel hooks on the outer
 * QueryClient; stub the reads so PR capture does not fail on console 401s.
 */
export async function installSettingsAudienceCapture(page, route) {
  if (route !== SETTINGS_AUDIENCE_CAPTURE_ROUTE) return;
  await page.route('**/api/billing/status', request =>
    request.fulfill({
      json: {
        isPro: true,
        plan: 'pro',
        stripeCustomerId: 'cus_fixture',
        stripeSubscriptionId: 'sub_fixture',
      },
    })
  );
  await page.route('**/api/dashboard/pixels', request => {
    if (request.request().method() !== 'GET') return request.fallback();
    return request.fulfill({ json: SETTINGS_AUDIENCE_PIXEL_SETTINGS });
  });
  await page.route('**/api/dashboard/pixels/health', request =>
    request.fulfill({ json: SETTINGS_AUDIENCE_PIXEL_HEALTH })
  );
  await page.route('**/api/billing/price-lock', request =>
    request.fulfill({ json: SETTINGS_AUDIENCE_PRICE_LOCK })
  );
}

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

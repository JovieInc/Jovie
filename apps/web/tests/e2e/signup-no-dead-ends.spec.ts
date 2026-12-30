import { expect, type Page, test } from '@playwright/test';
import { paywall } from '@/lib/billing/offer/paywall';
import known from './signup/known.json';
import { artist, handle, services } from './signup/stubs';

const transcript =
  '[aria-label="Onboarding Conversation"]:visible, [data-testid="onboarding-speaker-row"]:visible';
const composer =
  '[data-testid="onboarding-composer-dock"]:visible, textarea:visible, [contenteditable=true]:visible';
async function frame(page: Page, name: string) {
  const seen = [];
  if (await page.locator(transcript).count()) seen.push(name + '/transcript');
  if (await page.locator(composer).count()) seen.push(name + '/composer');
  expect
    .soft(seen.sort(), name)
    .toEqual(known.filter(key => key.startsWith(name + '/')).sort());
}
async function save(page: Page) {
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  const cta = page.getByTestId('homepage-primary-cta');
  await expect(cta).toBeVisible();
  await cta.scrollIntoViewIfNeeded();
  await cta.click();
  const who = page.getByRole('combobox', { name: 'Who are you?' });
  await expect(who).toBeEditable();
  await expect(page).toHaveURL(/\/start\?/);
  await frame(page, 'who');
  await who.fill(artist.name);
  await page.getByRole('option', { name: /Lumen Vale/ }).click();
  const music = page.getByTestId('onboarding-music-step');
  await expect(music).toContainText(artist.name);
  await frame(page, 'music');
  await music.getByRole('button', { name: 'That’s Me' }).click();
  const address = page.getByTestId('onboarding-address-step').locator('input');
  await expect(address).toHaveValue('lumenvale');
  await frame(page, 'address');
  await address.fill(handle);
  await page.getByTestId('onboarding-confirm-handle').click();
  await expect(
    page.getByRole('heading', { name: 'Save your page' })
  ).toBeVisible();
  await expect(
    page
      .locator('[data-onboarding-save]')
      .getByRole('paragraph')
      .filter({ hasText: handle })
  ).toHaveText('jov.ie/' + handle);
  await frame(page, 'A/save');
}
function social(page: Page, project: string) {
  const provider = project === 'instagram' ? 'Apple' : 'Google';
  return page.getByRole('button', {
    name: 'Continue with ' + provider,
    exact: true,
  });
}
for (const method of ['email', 'social']) {
  test(method + ' signup to paid', async ({ page }, info) => {
    const { errors, choices, visits } = await services(
      page,
      method,
      info.project.name
    );
    await save(page);
    if (info.project.name === 'instagram') {
      const first = page
        .getByRole('button', { name: /Continue with (Google|Apple|email)/i })
        .first();
      await expect(first).toHaveAccessibleName('Continue with email');
      await expect(
        page.getByRole('button', { name: /Continue with Google/ })
      ).toHaveCount(0);
    }
    if (method === 'email') {
      await page.getByRole('button', { name: 'Continue with email' }).click();
      const email = page.getByLabel('Email', { exact: true });
      await email.fill('lumen@example.test');
      await frame(page, 'A/email');
      await page.getByRole('button', { name: 'Send Code' }).click();
      const code = page.getByLabel('Digit 1 of 6');
      await expect(code).toBeEnabled();
      await frame(page, 'A/code');
      await code.pressSequentially('123456');
    } else await social(page, info.project.name).click();
    const start = page.getByRole('button', { name: paywall.button });
    await expect(start).toBeVisible();
    await expect(page).toHaveURL(/\/onboarding\/checkout$/);
    await frame(page, 'checkout');
    expect(choices).toEqual({ artist: artist.id, handle });
    await info.attach('checkout', {
      body: await page.screenshot(),
      contentType: 'image/png',
    });
    await start.click();
    await expect(page.getByTestId('checkout-success-paid')).toBeVisible();
    await frame(page, 'paid');
    await expect(
      page.getByText(/payment received|you.re on jovie pro/i)
    ).toBeVisible();
    await expect(page).toHaveURL(
      /\/billing\/success\?session_id=cs_test_signup&plan_id=pro&source=onboarding$/
    );
    expect(errors).toEqual([]);
    expect(visits.slice(0, method === 'email' ? 3 : 4)).toEqual(
      method === 'email'
        ? ['/', '/start', '/onboarding/checkout']
        : ['/', '/start', '/start', '/onboarding/checkout']
    );
  });
}
test('owned artist can switch accounts or choose another artist', async ({
  page,
}) => {
  const { errors } = await services(page, 'owned');
  await page.goto('/start');
  await expect(page.getByRole('button', { name: /Not me/i })).toBeVisible();
  expect
    .soft(await page.getByText(/Switch Account/i).isVisible())
    .toBe(!known.includes('B/owned/switch'));
  await frame(page, 'owned');
  await page.getByRole('button', { name: /Not me/i }).click();
  await expect(
    page.getByRole('combobox', { name: 'Who are you?' })
  ).toBeEditable();
  expect(errors).toEqual([]);
});
test('held after signup', async ({ page }, info) => {
  const { errors } = await services(page, 'hold', info.project.name);
  await save(page);
  await social(page, info.project.name).click();
  await expect(page).toHaveURL(/\/waitlist$/);
  await frame(page, 'held');
  await expect(
    page.getByText(/reserved|address is saved/i).first()
  ).toBeVisible();
  await expect(
    page.getByText('jov.ie/' + handle, { exact: true })
  ).toBeVisible();
  const check = page.getByRole('button', { name: 'Check Again' });
  await expect(check).toBeEnabled();
  await page.route(
    '**/api/onboarding/claim',
    route => route.fulfill({ json: { claimed: 1, readyForCheckout: true } }),
    { times: 1 }
  );
  await check.click();
  await expect(page).toHaveURL(/\/onboarding\/checkout$/);
  await expect(page.getByTestId('onboarding-checkout-start')).toBeEnabled();
  expect(errors).toEqual([]);
});

test('handle link and a stalled artist lookup', async ({ page }) => {
  const { errors } = await services(page);
  await page.goto('/start?handle=' + handle);
  await expect(page.getByTestId('onboarding-chat')).toBeVisible();
  await frame(page, 'B/link');
  await page.goto('/start');
  const who = page.getByRole('combobox', { name: 'Who are you?' });
  await who.fill(artist.name);
  await page.clock.install();
  await page.route('**/api/chat', () => {});
  const sent = page.waitForRequest('**/api/chat', { timeout: 3000 });
  await page.getByRole('option', { name: /Lumen Vale/ }).click();
  await sent;
  await page.clock.runFor(20000);
  const retry = page.getByRole('button', { name: /try again/i });
  if (known.includes('D/hung')) {
    await expect(
      page.getByRole('button', { name: 'That’s Me' })
    ).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Not me' })).toBeDisabled();
    expect(await retry.count()).toBe(0);
  } else {
    await expect(retry).toBeEnabled();
  }
  expect(errors).toEqual([]);
});

test('a stale tab must leave recovery and Stripe Back must restore both actions', async ({
  page,
}) => {
  const { errors } = await services(page);
  await page.route('**/api/onboarding/conversation', route =>
    route.request().method() === 'POST'
      ? route.fallback()
      : route.fulfill({ status: 409, json: {} })
  );
  await page.goto('/start');
  await page.getByRole('button', { name: 'Start Over' }).click();
  await expect(
    page.getByRole('combobox', { name: 'Who are you?' })
  ).toBeEditable();
  await page.goto('/onboarding/checkout');
  await page.route('**/api/stripe/checkout', route =>
    route.fulfill({
      json: { url: new URL('/onboarding/checkout#stripe', page.url()).href },
    })
  );
  const start = page.getByTestId('onboarding-checkout-start');
  const request = page.waitForResponse('**/api/stripe/checkout', {
    timeout: 3000,
  });
  await start.click();
  await request;
  await expect(page).toHaveURL(/#stripe$/);
  await page.goBack();
  await page.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent('pageshow', { persisted: true })
    )
  );
  await expect(start).toBeEnabled();
  await expect(page.getByTestId('onboarding-checkout-skip')).toBeEnabled();
  await page.goto('/start?resume=profile-ready');
  await expect(page.getByTestId('onboarding-live-done')).toHaveAttribute(
    'href',
    '/app/chat?from=onboarding&panel=profile'
  );
  await expect(page.getByRole('button', { name: 'Share It' })).toBeEnabled();
  await frame(page, 'live');
  expect(errors).toEqual([]);
});

test('recover the saved conversation after sign-in', async ({ page }, info) => {
  const { errors } = await services(page, 'recovery', info.project.name);
  await save(page);
  const outcomes = [
    ['no-op', { claimed: 0 }],
    ['error', {}],
    ['identity-conflict', { errorCode: 'SPOTIFY_IDENTITY_CONFLICT' }],
    ['intake-required', { waitlistIntakeRequired: true }],
  ] as const;
  for (const [status, json] of outcomes) {
    await page.route(
      '**/api/onboarding/claim',
      route => route.fulfill({ status: status === 'error' ? 503 : 200, json }),
      { times: status === 'error' ? 2 : 1 }
    );
    if (status === 'no-op') await social(page, info.project.name).click();
    else if (status === 'intake-required') await page.reload();
    else await page.getByRole('button', { name: 'Try Again' }).click();
    const card = page.locator('[data-claim-status="' + status + '"]');
    await expect(card).toBeVisible();
    await expect(
      card.getByRole('button', {
        name: status === 'identity-conflict' ? 'Switch Account' : 'Try Again',
      })
    ).toBeEnabled();
    await expect(
      card.getByRole('button', { name: 'Start Over' })
    ).toBeEnabled();
    await frame(page, status);
  }
  // The saved-page flow recovers intake through a new claim attempt.
  await page.getByRole('button', { name: 'Try Again' }).click();
  await expect(page).toHaveURL(/\/onboarding\/checkout$/);
  await expect(page.getByTestId('onboarding-checkout-start')).toBeEnabled();
  expect(errors).toEqual([]);
});

import { expect, type Page, test } from '@playwright/test';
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
  await page.getByRole('link', { name: 'Claim your profile' }).first().click();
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
    page.getByRole('heading', { name: new RegExp(handle) })
  ).toBeVisible();
  await frame(page, 'A/save');
}
for (const method of ['email', 'google']) {
  test(method + ' signup to paid', async ({ page }, info) => {
    const { errors, choices, visits } = await services(page, method);
    await save(page);
    if (info.project.name === 'instagram') {
      const first = page
        .getByRole('button', { name: /Google/i })
        .or(page.getByRole('textbox', { name: 'Email' }))
        .first();
      expect
        .soft(await first.evaluate(element => element.tagName))
        .toMatch(known.includes('A/instagram-google') ? /button/i : /input/i);
    }
    if (method === 'email') {
      const email = page.locator('#auth-email');
      await email.fill('lumen@example.test');
      await frame(page, 'A/email');
      await page.getByRole('button', { name: 'Send sign-in code' }).click();
      const code = page.locator('input[autocomplete="one-time-code"]').first();
      await expect(code).toBeEnabled();
      await frame(page, 'A/code');
      await code.fill('123456');
    } else
      await page.getByRole('button', { name: /Continue with Google/ }).click();
    const start = page.getByRole('button', { name: 'Start for $20' });
    await expect(start).toBeVisible();
    await expect(page).toHaveURL(/\/onboarding\/checkout$/);
    await frame(page, 'checkout');
    expect(choices).toEqual({ artist: artist.id, handle });
    await info.attach('checkout', {
      body: await page.screenshot(),
      contentType: 'image/png',
    });
    await start.click();
    await expect(
      page
        .getByTestId('onboarding-live-step')
        .or(page.getByTestId('checkout-success-paid'))
    ).toBeVisible();
    await frame(page, 'paid');
    if (known.includes('E/paid/receipt')) {
      await expect(page.getByTestId('onboarding-live-done')).toHaveAttribute(
        'href',
        '/app/chat?from=onboarding&panel=profile'
      );
      await expect(
        page.getByRole('button', { name: 'Share It' })
      ).toBeEnabled();
    } else
      await expect(
        page.getByText(/payment received|you.re on jovie pro/i)
      ).toBeVisible();
    expect
      .soft(page.url().includes('/billing/success?'))
      .toBe(!known.includes('E/paid/receipt'));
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
test('held after signup', async ({ page }) => {
  const { errors } = await services(page, 'hold');
  await save(page);
  await page.getByRole('button', { name: /Continue with Google/ }).click();
  await expect(page).toHaveURL(/\/waitlist$/);
  await frame(page, 'held');
  await expect(
    page.getByText(/reserved|address is saved/i).first()
  ).toBeVisible();
  expect
    .soft(await page.getByRole('button', { name: 'Check Again' }).isVisible())
    .toBe(!known.includes('C/held/check'));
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
    await expect(page.locator('[data-music-state="loading"]')).toBeVisible();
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
    route.fulfill({ status: 409, json: {} })
  );
  await page.goto('/start');
  const retry = page.getByRole('button', { name: 'Try Again' });
  if (known.includes('D/stale-tab')) {
    const res = page.waitForResponse('**/api/onboarding/conversation', {
      timeout: 3000,
    });
    await retry.click();
    expect((await res).status()).toBe(409);
    await expect(retry).toBeEnabled();
  } else
    await expect(
      page.getByRole('combobox', { name: 'Who are you?' })
    ).toBeEditable();
  await page.goto('/onboarding/checkout');
  await page.route('**/api/stripe/checkout', route =>
    route.fulfill({ json: { url: '#stripe' } })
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
  expect(await start.isEnabled()).toBe(!known.includes('E/stripe-back'));
  expect(await page.getByTestId('onboarding-checkout-skip').isEnabled()).toBe(
    !known.includes('E/stripe-back')
  );
  expect(errors).toEqual([]);
});

test('recover the saved conversation after sign-in', async ({ page }) => {
  const { errors } = await services(page);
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
      { times: 1 }
    );
    if (status === 'no-op')
      await page.getByRole('button', { name: /Continue with Google/ }).click();
    else await page.reload();
    const card = page.locator('[data-claim-status="' + status + '"]');
    if (known.includes('A/' + status)) {
      await expect(card).toBeVisible();
      expect(
        await page
          .getByRole('button', { name: /try again|switch account|start over/i })
          .count()
      ).toBe(0);
    } else if (status === 'intake-required') {
      await expect(
        page.getByTestId('onboarding-intake-social-url')
      ).toBeEditable();
    } else
      await expect(
        page
          .getByRole('button', { name: /try again|switch account|start over/i })
          .first()
      ).toBeEnabled();
  }
  expect(errors).toEqual([]);
});

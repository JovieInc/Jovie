import { expect, test } from '@playwright/test';

const name = 'Mira Quill';
const empty = {
  identityId: null,
  owned: false,
  conversationId: null,
  messages: [],
};
const pick = {
  id: 'artist-1',
  role: 'user',
  metadata: { spotifyArtistId: '1234567890123456789012' },
  parts: [{ type: 'text', text: 'Selected: ' + name }],
};

test.use({
  storageState: { cookies: [], origins: [] },
  colorScheme: 'dark',
  reducedMotion: 'reduce',
});
test.beforeEach(async ({ page }) => {
  await page.route('**/api/spotify/search**', route =>
    route.fulfill({ json: [] })
  );
  await page.route('**/api/onboarding/conversation', route =>
    route.fulfill({ json: empty })
  );
  await page.clock.install();
});

for (const width of [390, 1440]) {
  test(
    'a stalled step retries the same event once at ' + width,
    async ({ page }, info) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      const requests: string[] = [];
      await page.route('**/api/chat', route => {
        requests.push(route.request().postData() ?? '');
      });
      await page.goto('/start');
      const input = page.getByRole('combobox', { name: 'Who are you?' });
      await input.fill(name);
      await page.getByTestId('onboarding-who-scratch').click();
      await expect.poll(() => requests.length).toBe(1);
      await page.clock.fastForward(15001);
      await expect.poll(() => requests.length).toBe(2);
      expect(requests[1]).toBe(requests[0]);
      await page.clock.fastForward(15001);
      const retry = page.getByRole('button', {
        name: 'Try Again',
        exact: true,
      });
      await expect(retry).toBeEnabled();
      await expect(input).toHaveValue(name);
      await expect(page.locator('textarea')).toHaveCount(0);
      const path = info.outputPath('retry-' + width + '.png');
      await page.screenshot({ path });
      await info.attach('retry-' + width, { path, contentType: 'image/png' });
      await retry.click();
      await expect.poll(() => requests.length).toBe(3);
    }
  );
}
for (const [status, errorCode] of [
  [409, 'ONBOARDING_CONTEXT_CHANGED'],
  [403, 'ACCOUNT_UNAVAILABLE'],
] as const) {
  test(
    'a changed session restores without resending ' + status,
    async ({ page }) => {
      await page.goto('/start');
      const input = page.getByRole('combobox', { name: 'Who are you?' });
      await input.fill(name);
      let reads = 0;
      await page.route('**/api/onboarding/conversation', route => {
        reads++;
        return route.fulfill({ json: empty });
      });
      await page.route('**/api/chat', route =>
        route.fulfill({ status, json: { errorCode, error: 'Session changed' } })
      );
      await page.getByTestId('onboarding-who-scratch').click();
      await expect.poll(() => reads).toBe(1);
      await expect(input).toBeEnabled();
      await expect(input).toHaveValue(name);
      await expect(page.getByTestId('onboarding-message-recovery')).toHaveCount(
        0
      );
    }
  );
}
test('restoring an unfinished pick returns to the name field', async ({
  page,
}) => {
  await page.goto('/start');
  await page.getByRole('combobox').fill(name);
  await page.route('**/api/onboarding/conversation', route =>
    route.fulfill({
      json: { ...empty, conversationId: 'fresh', messages: [pick] },
    })
  );
  await page.route('**/api/chat', route =>
    route.fulfill({
      status: 409,
      json: { errorCode: 'ONBOARDING_CONTEXT_CHANGED' },
    })
  );
  await page.getByTestId('onboarding-who-scratch').click();
  await expect(page.getByRole('combobox')).toHaveValue(name);
  await expect(page.getByTestId('onboarding-message-recovery')).toHaveCount(0);
  await expect(page.locator('textarea')).toHaveCount(0);
});

test('cold restore gives up ten seconds after the first paint', async ({
  page,
}) => {
  await page.goto('/start');
  await page.getByRole('combobox').fill(name);
  await page.route('**/api/onboarding/conversation', () => {});
  await page.route('**/api/chat', route =>
    route.fulfill({
      status: 409,
      json: { errorCode: 'ONBOARDING_CONTEXT_CHANGED' },
    })
  );
  await page.getByTestId('onboarding-who-scratch').click();
  await expect(page.getByText('Restoring your conversation…')).toBeVisible();
  await page.clock.fastForward(10001);
  await expect(page.getByRole('combobox')).toBeEnabled();
});

for (const [status, errorCode, button, attempts] of [
  [403, 'TURNSTILE_REQUIRED', 'Try Security Check Again', 1],
  [503, 'INTERNAL_ERROR', 'Try Again', 2],
] as const) {
  test(
    'an interrupted choice stays editable after ' + errorCode,
    async ({ page }) => {
      let posts = 0;
      await page.route('**/api/chat', route => {
        posts++;
        return route.fulfill({ status, json: { errorCode } });
      });
      await page.goto('/start');
      const input = page.getByRole('combobox', { name: 'Who are you?' });
      await input.fill(name);
      await page.getByTestId('onboarding-who-scratch').click();
      await expect(
        page.getByRole('button', { name: button, exact: true })
      ).toBeEnabled();
      expect(posts).toBe(attempts);
      await expect(input).toHaveValue(name);
      await expect(input).toBeEditable();
      await expect(page.locator('textarea')).toHaveCount(0);
    }
  );
}

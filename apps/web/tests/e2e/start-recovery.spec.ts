import { expect, test } from '@playwright/test';
import { onboardingStep } from '../../lib/rate-limit/onboarding-step';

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

async function stalledLookup(
  page: import('@playwright/test').Page,
  path: string,
  value: string
) {
  let requests = 0;
  await page.route(path, () => {
    requests++;
  });
  const input = page.getByRole(
    path.includes('spotify') ? 'combobox' : 'textbox'
  );
  await input.fill(value);
  await expect.poll(() => requests).toBe(1);
  await page.clock.fastForward(12000);
  await page.clock.runFor(1200);
  expect(requests).toBe(1);
  await page.clock.fastForward(2000);
  await page.clock.runFor(100);
  await expect.poll(() => requests).toBe(2);
  await page.clock.fastForward(15001);
  const retry = page.getByRole('button', { name: 'Try Again', exact: true });
  await expect(retry).toBeEnabled();
  await expect(input).toHaveValue(value);
  await retry.click();
  await expect.poll(() => requests).toBe(3);
}

test('artist lookup retries once and keeps the name', async ({ page }) => {
  await page.goto('/start');
  await stalledLookup(page, '**/api/spotify/search**', name);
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
  [429, 'ONBOARDING_STEP_LIMITED', 'Try Again', 1],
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
      if (button === 'Try Again') {
        await expect(
          page.getByText('We couldn’t save your choice', { exact: true })
        ).toBeVisible();
        await expect(page.getByText(/Too many anonymous chat/)).toHaveCount(0);
      }
      await expect(input).toHaveValue(name);
      await expect(input).toBeEditable();
      await expect(page.locator('textarea')).toHaveCount(0);
    }
  );
}

// Simulate an exhausted typed-chat budget. Exercise the same payload
// classifier as the route against messages serialized by the real SDK.
test('step buttons keep working on a shared carrier after a lost response', async ({
  page,
}) => {
  const handle = 'miraquill';

  await page.route('**/api/handle/check**', route =>
    route.fulfill({ json: { available: true, handle } })
  );
  await page.goto('/start');
  const input = page.getByRole('combobox');
  await input.fill(name);
  const turns = new Map<string, import('ai').UIMessage>();
  let posts = 0;
  await page.route('**/api/chat', route => {
    const turn: import('ai').UIMessage = route
      .request()
      .postDataJSON()
      .messages.at(-1);
    if (!onboardingStep(turn))
      return route.fulfill({
        status: 429,
        json: { error: 'Too many anonymous chat requests' },
      });
    turns.set(turn.id, turn);
    posts++;
    if (posts === 1) return route.abort();
    return route.fulfill({
      status: 409,
      json: { errorCode: 'ONBOARDING_CONTEXT_CHANGED' },
    });
  });
  await page.route('**/api/onboarding/conversation', route => {
    const [choice, confirmed] = turns.values();
    const parts = [
      {
        type: 'tool-checkHandle',
        toolCallId: 'address',
        state: 'output-available',
        input: { handle },
        output: { action: 'check_handle', handle },
      },
    ];
    const messages = [
      choice,
      { id: 'suggestion', role: 'assistant', parts },
      ...(confirmed ? [confirmed] : []),
    ];
    return route.fulfill({ json: { ...empty, messages } });
  });
  await page.getByTestId('onboarding-who-scratch').click();
  const field = page.getByRole('textbox', { name: 'Your Address' });
  await expect(field).toHaveValue(handle);
  expect(turns.size).toBe(1);
  expect(posts).toBe(2);
  await stalledLookup(
    page,
    '**/api/handle/check?handle=miramusic*',
    'miramusic'
  );
  await page.unroute('**/api/handle/check**');
  await page.route('**/api/handle/check**', route =>
    route.fulfill({ json: { available: true } })
  );
  await field.fill('quillmusic');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect.poll(() => turns.size).toBe(2);
  await expect(field).toHaveValue('quillmusic');
  await expect(field).toBeEnabled();
  await expect(page.locator('textarea')).toHaveCount(0);
  await expect(page.getByText(/Too many anonymous chat/)).toHaveCount(0);
});

test('a repeated artist pick opens the saved music step on a shared carrier', async ({
  page,
}) => {
  const artist = {
    id: pick.metadata.spotifyArtistId,
    name,
    url: 'https://open.spotify.com/artist/' + pick.metadata.spotifyArtistId,
    followers: 180,
  };
  await page.route('**/api/spotify/search**', route =>
    route.fulfill({ json: [artist] })
  );
  await page.goto('/start');
  await page.route('**/api/chat', route => {
    const turn = route.request().postDataJSON().messages.at(-1);
    return onboardingStep(turn)
      ? route.fulfill({
          status: 409,
          json: { errorCode: 'ONBOARDING_CONTEXT_CHANGED' },
        })
      : route.fulfill({
          status: 429,
          json: { error: 'Too many anonymous chat requests' },
        });
  });
  await page.route('**/api/onboarding/conversation', route =>
    route.fulfill({
      json: {
        ...empty,
        messages: [
          pick,
          {
            id: 'assistant:artist-1',
            role: 'assistant',
            parts: [
              {
                type: 'tool-confirmSpotifyArtist',
                toolCallId: 'artist',
                state: 'output-available',
                input: pick.metadata,
                output: {
                  action: 'spotify_artist_confirmed',
                  spotifyArtistId: artist.id,
                  artist,
                },
              },
            ],
          },
        ],
      },
    })
  );
  await page.getByRole('combobox').fill(name);
  await page.getByRole('option').first().click();
  await expect(page.getByRole('button', { name: 'That’s Me' })).toBeEnabled();
  await expect(page.locator('textarea')).toHaveCount(0);
});

for (const width of [390, 1440]) {
  test(
    'recovery uses the setup frame and can start over at ' + width,
    async ({ page }, info) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.goto('/start');
      const input = page.getByRole('combobox');
      await input.fill(name);
      const heading = page.getByTestId('onboarding-step-headline');
      const top = (await heading.boundingBox())?.y;
      const size = await heading.evaluate(
        element => getComputedStyle(element).fontSize
      );
      let resets = 0;
      await page.route('**/api/onboarding/conversation', route => {
        if (route.request().method() === 'POST') {
          expect(route.request().postDataJSON().action).toBe('restart');
          resets++;
          return route.fulfill({ json: { success: true } });
        }
        return route.fulfill({ json: {} });
      });
      await page.route('**/api/chat', route =>
        route.fulfill({
          status: 409,
          json: { errorCode: 'ONBOARDING_CONTEXT_CHANGED' },
        })
      );
      await page.getByTestId('onboarding-who-scratch').click();
      await expect(heading).toHaveText('Let’s pick up where you left off');
      await expect(heading).toHaveCSS('font-size', size);
      expect((await heading.boundingBox())?.y).toBe(top);
      await expect(
        page.getByText('We couldn’t load your last step', { exact: true })
      ).toBeVisible();
      await expect(page.getByRole('link', { name: 'Open Jovie' })).toHaveCount(
        0
      );
      await expect(page.getByRole('button', { name: 'Log Out' })).toHaveCount(
        0
      );
      await expect(
        page.getByRole('button', { name: 'Try Again' })
      ).toBeEnabled();
      await info.attach('recovery-' + width, {
        body: await page.screenshot({
          path: info.outputPath('recovery-' + width + '.png'),
        }),
        contentType: 'image/png',
      });
      await page.getByRole('button', { name: 'Start Over' }).click();
      await expect(input).toHaveValue('');
      expect(resets).toBe(1);
    }
  );
}

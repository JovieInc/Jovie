import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './setup';
import { waitForHydration } from './utils/smoke-test-utils';

test.use({ storageState: { cookies: [], origins: [] } });

type StreamChunk = Record<string, unknown>;

const CHAT_PANEL = '[data-testid="onboarding-chat"]';
const COMPOSER_TEXTAREA = '[aria-label="Chat message input" i]';
const TEST_AVATAR_PNG_PATH = join(
  __dirname,
  '../../public/avatars/default-user.png'
);
const IGNORABLE_CONSOLE_ERRORS = [
  /favicon/i,
  /ResizeObserver loop/i,
  /eval\(\) is not supported.*React requires eval/i,
] as const;

declare global {
  interface Window {
    __jovieE2eLayoutShift?: number;
  }
}

async function installLayoutShiftObserver(page: Page) {
  await page.addInitScript(() => {
    window.__jovieE2eLayoutShift = 0;
    try {
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          const layoutShift = entry as PerformanceEntry & {
            hadRecentInput?: boolean;
            value?: number;
          };
          if (!layoutShift.hadRecentInput) {
            window.__jovieE2eLayoutShift =
              (window.__jovieE2eLayoutShift ?? 0) + (layoutShift.value ?? 0);
          }
        }
      }).observe({ type: 'layout-shift', buffered: true });
    } catch {
      window.__jovieE2eLayoutShift = 0;
    }
  });
}

async function readLayoutShift(page: Page): Promise<number> {
  return page.evaluate(() => window.__jovieE2eLayoutShift ?? 0);
}

function collectConsoleFailures(page: Page) {
  const failures: string[] = [];
  page.on('console', msg => {
    if (msg.type() === 'error') {
      const location = msg.location().url;
      failures.push(location ? `${msg.text()} (${location})` : msg.text());
    }
  });
  page.on('pageerror', error => {
    failures.push(error.message);
  });
  return failures;
}

async function pickOnStepOne(page: Page, name: string) {
  const who = page.getByRole('combobox', { name: 'Who are you?' });
  await expect(who).toBeEditable();
  await who.fill(name);
  const match = page
    .getByTestId('onboarding-who-matches')
    .getByRole('option', { name: new RegExp(name) });
  await expect(match).toBeVisible();
  const response = page.waitForResponse('**/api/chat');
  await who.press('Enter');
  await response;
}

function relevantConsoleFailures(failures: readonly string[]) {
  return failures.filter(
    failure => !IGNORABLE_CONSOLE_ERRORS.some(pattern => pattern.test(failure))
  );
}

function uiStreamBody(chunks: readonly StreamChunk[]) {
  return `${chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('')}data: [DONE]\n\n`;
}

function textAndToolStream({
  messageId,
  text,
  toolName,
  toolCallId,
  input,
  output,
  suggestedHandle,
}: {
  readonly messageId: string;
  readonly text: string;
  readonly toolName: string;
  readonly toolCallId: string;
  readonly input: Record<string, unknown>;
  readonly output: Record<string, unknown>;
  /** The address the server proposes in the same turn. */
  readonly suggestedHandle?: string;
}) {
  return uiStreamBody([
    { type: 'start', messageId },
    { type: 'start-step' },
    { type: 'text-start', id: `${messageId}-text` },
    { type: 'text-delta', id: `${messageId}-text`, delta: text },
    { type: 'text-end', id: `${messageId}-text` },
    {
      type: 'tool-input-available',
      toolName,
      toolCallId,
      input,
    },
    {
      type: 'tool-output-available',
      toolCallId,
      output,
    },
    ...(suggestedHandle
      ? [
          {
            type: 'tool-input-available',
            toolName: 'checkHandle',
            toolCallId: 'tool-handle',
            input: { handle: suggestedHandle },
          },
          {
            type: 'tool-output-available',
            toolCallId: 'tool-handle',
            output: { action: 'check_handle', handle: suggestedHandle },
          },
        ]
      : []),
    { type: 'finish-step' },
    { type: 'finish', finishReason: 'stop' },
  ]);
}

function textStream({ messageId, text }: { messageId: string; text: string }) {
  return uiStreamBody([
    { type: 'start', messageId },
    { type: 'start-step' },
    { type: 'text-start', id: `${messageId}-text` },
    { type: 'text-delta', id: `${messageId}-text`, delta: text },
    { type: 'text-end', id: `${messageId}-text` },
    { type: 'finish-step' },
    { type: 'finish', finishReason: 'stop' },
  ]);
}

async function mockOnboardingChat(
  page: import('@playwright/test').Page,
  {
    keepPickerOpen = false,
    suggestedHandle,
  }: {
    readonly keepPickerOpen?: boolean;
    readonly suggestedHandle?: string;
  } = {}
) {
  let chatRequestCount = 0;

  await page.route('**/api/spotify/search**', async route => {
    const query = new URL(route.request().url()).searchParams
      .get('q')
      ?.toLowerCase();
    const results = query?.includes('muse')
      ? [
          {
            id: 'artist-muse-petal',
            name: 'Muse Petal',
            url: 'https://open.spotify.com/artist/artist-muse-petal',
            followers: 8_400,
            popularity: 37,
          },
          {
            id: 'artist-bloc-party',
            name: 'Bloc Party',
            url: 'https://open.spotify.com/artist/artist-bloc-party',
            followers: 6_700,
            popularity: 34,
          },
        ]
      : [
          {
            id: 'artist-1',
            name: 'Test Artist',
            url: 'https://open.spotify.com/artist/artist-1',
            imageUrl: 'https://i.scdn.co/image/test-artist',
            followers: 12_300,
            popularity: 48,
          },
        ];
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(results),
    });
  });
  await page.route('https://i.scdn.co/**', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'image/png',
      path: TEST_AVATAR_PNG_PATH,
    });
  });
  await page.route('**/_next/image?**', async route => {
    const sourceUrl = new URL(route.request().url()).searchParams.get('url');
    if (sourceUrl?.startsWith('https://i.scdn.co/')) {
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        path: TEST_AVATAR_PNG_PATH,
      });
      return;
    }
    await route.continue();
  });

  await page.route('**/api/chat', async route => {
    chatRequestCount += 1;
    const body = route.request().postDataJSON() as {
      readonly mode?: string;
      readonly messages?: Array<{ metadata?: { spotifyArtistId?: unknown } }>;
    };
    expect(body.mode).toBe('onboarding');
    expect(Array.isArray(body.messages)).toBe(true);
    // A step-1 pick (JOV-17962) carries the Spotify id and is confirmed.
    const picked =
      typeof body.messages?.at(-1)?.metadata?.spotifyArtistId === 'string';

    const stream =
      chatRequestCount === 1 && !picked
        ? textAndToolStream({
            messageId: 'assistant-search',
            text: "Awesome, let's do it. Pick the exact Spotify artist.",
            toolName: 'searchSpotifyArtist',
            toolCallId: 'tool-search',
            input: { query: 'Test Artist' },
            output: {
              action: 'open_artist_picker',
              query: 'Test Artist',
              summary: 'Pick the exact Spotify artist.',
            },
          })
        : textAndToolStream({
            messageId: 'assistant-confirm',
            text: 'Pulled you up. 12.3K Spotify followers and enough signal to treat the release setup seriously. The gap is the downstream layer, not the songs.',
            toolName: 'confirmSpotifyArtist',
            toolCallId: 'tool-confirm',
            input: { spotifyArtistId: 'artist-1' },
            output: {
              action: 'spotify_artist_confirmed',
              spotifyArtistId: 'artist-1',
              artist: {
                id: 'artist-1',
                name: 'Test Artist',
                url: 'https://open.spotify.com/artist/artist-1',
                imageUrl: 'https://i.scdn.co/image/test-artist',
                followers: 12_300,
                popularity: 48,
                genres: ['progressive house'],
                dspMatches: [
                  {
                    id: 'apple-music',
                    label: 'Apple Music',
                    platform: 'applemusic',
                    url: 'https://music.apple.com/us/artist/test-artist',
                  },
                ],
              },
              summary: 'Test Artist matched on Spotify.',
            },
            suggestedHandle,
          });
    const responseBody =
      keepPickerOpen && chatRequestCount > 1
        ? textStream({
            messageId: 'assistant-follow-up',
            text: 'Here is the next step while we keep the artist picker open.',
          })
        : stream;

    await route.fulfill({
      status: 200,
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache',
        'set-cookie':
          'jovie_onboarding_session=e2e-session; Path=/; HttpOnly; SameSite=Lax',
      },
      body: responseBody,
    });
  });

  return () => chatRequestCount;
}

async function mockOnboardingChatFailure(
  page: import('@playwright/test').Page
) {
  await page.route('**/api/chat', async route => {
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({
        error: 'Authentication service is initializing. Please try again.',
      }),
    });
  });
}

test.describe('canonical /start onboarding chat', () => {
  test.setTimeout(360_000);

  test.beforeEach(async ({ page }) => {
    page.setDefaultNavigationTimeout(240_000);
  });

  test('redirect shims land on /start without loops', async ({ page }) => {
    const navigations: string[] = [];
    page.on('framenavigated', frame => {
      if (frame === page.mainFrame()) navigations.push(frame.url());
    });

    await page.goto('/onboarding?resume=spotify', {
      waitUntil: 'domcontentloaded',
    });
    await expect(page).toHaveURL(/\/start\?resume=spotify$/);
    await expect(page.locator(CHAT_PANEL)).toBeVisible();
    expect(navigations.length).toBeLessThanOrEqual(3);

    await page.goto('/waitlist', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/waitlist(?:\?|$)/);
    await expect(page.locator('#auth-form')).toBeVisible();
  });

  test('first screen is the quiet Who are you? step and stays still', async ({
    page,
  }) => {
    const consoleFailures = collectConsoleFailures(page);
    await page.setViewportSize({ width: 1280, height: 820 });
    await installLayoutShiftObserver(page);
    await page.goto('/start', { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);
    // JOV-17962: no app shell, no chat, no numbered rail. One thing.
    await expect(page.getByTestId('onboarding-step-frame')).toBeVisible();
    await expect(page.locator('[data-app-shell-frame="true"]')).toHaveCount(0);
    await expect(page.getByTestId('onboarding-who-step')).toBeVisible();
    await expect(page.locator(COMPOSER_TEXTAREA)).toHaveCount(0);
    await expect(page.getByTestId('onboarding-start-step-rail')).toHaveCount(0);
    await page.getByRole('button', { name: 'Onboarding options' }).click();
    const signIn = page.getByRole('menuitem', { name: 'Sign in' });
    await expect(signIn).toHaveAttribute('href', /\/signin/);
    await page.keyboard.press('Escape');
    const who = page.getByRole('combobox', { name: 'Who are you?' });
    await who.fill('Plan my next release');
    await expect(who).toHaveValue('Plan my next release');
    await who.fill('');
    expect(await readLayoutShift(page)).toBeLessThanOrEqual(0.02);
    expect(
      relevantConsoleFailures(consoleFailures),
      `Unexpected /start console failures: ${consoleFailures.join('\n')}`
    ).toEqual([]);
  });

  for (const { width, height, middle } of [
    { width: 1440, height: 900, middle: 232 },
    { width: 390, height: 844, middle: 172 },
  ]) {
    test(`headline holds one height at ${width}x${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.route('**/api/spotify/search**', route =>
        route.fulfill({ json: [] })
      );
      await page.goto('/start', { waitUntil: 'domcontentloaded' });
      await waitForHydration(page);

      const headline = page.getByTestId('onboarding-step-headline');
      const readMiddle = async () => {
        const box = await headline.boundingBox();
        if (!box) throw new Error('Setup headline is not visible');
        return box.y + box.height / 2;
      };
      await expect(headline).toBeVisible();
      expect(Math.abs((await readMiddle()) - middle)).toBeLessThanOrEqual(1);

      await page.locator('[data-onboarding-who-input]').fill('zzqxv');
      await expect(page.getByTestId('onboarding-who-step')).toHaveAttribute(
        'data-search-state',
        'empty'
      );
      expect(Math.abs((await readMiddle()) - middle)).toBeLessThanOrEqual(1);
    });
  }

  test('narrow screen keeps the whole step 1 usable', async ({ page }) => {
    await page.setViewportSize({ width: 615, height: 407 });
    await page.goto('/start', { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);
    const who = page.getByRole('combobox', { name: 'Who are you?' });
    await expect(who).toBeInViewport();
    await who.fill('Test Artist');
    await expect(page.getByTestId('onboarding-who-scratch')).toBeVisible();
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('homepage starter prompt auto-submits into a conversation', async ({
    page,
  }) => {
    const getChatRequestCount = await mockOnboardingChat(page);
    const prompt = 'Hey, I want to get access to Jovie.';

    await page.goto(`/start?starter_prompt=${encodeURIComponent(prompt)}`, {
      waitUntil: 'domcontentloaded',
    });
    await waitForHydration(page);

    // The reply opens the picker, so step 1 takes over with its query.
    await expect(page.getByTestId('onboarding-who-step')).toBeVisible();
    await expect(
      page.getByRole('combobox', { name: 'Who are you?' })
    ).toHaveValue('Test Artist');
    expect(getChatRequestCount()).toBe(1);
  });

  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    test(`steps 1 to 4 keep one headline height at ${width}x${height}`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height });
      await mockOnboardingChat(page, { suggestedHandle: 'ivolindqvist' });
      await page.route('**/api/handle/check?*', route => {
        const taken = route.request().url().endsWith('handle=taken');
        return route.fulfill({
          json: taken
            ? {
                available: false,
                reason: 'taken',
                suggestedAlternatives: ['taken1', 'taken2', 'taken3'],
              }
            : { available: true, reason: 'available' },
        });
      });
      await page.goto('/start', { waitUntil: 'domcontentloaded' });
      await waitForHydration(page);
      const headline = page.getByTestId('onboarding-step-headline');
      const before = await headline.boundingBox();
      await pickOnStepOne(page, 'Test Artist');

      const step = page.getByTestId('onboarding-music-step');
      await expect(step).toHaveAttribute('data-music-state', 'ready');
      await expect(headline).toHaveText('Is this you?');
      expect((await headline.boundingBox())?.y).toBe(before?.y);
      await expect(
        step.getByRole('button', { name: 'That’s Me' })
      ).toBeInViewport({ ratio: 1 });
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth
        )
      ).toBeLessThanOrEqual(0);
      await testInfo.attach(`music-step-${width}`, {
        body: await page.screenshot(),
        contentType: 'image/png',
      });

      const answer = step.getByRole('button', { name: 'That’s Me' });
      const answerTop = (await answer.boundingBox())?.y;
      await answer.click();
      const addressStep = page.getByTestId('onboarding-address-step');
      const next = addressStep.getByRole('button', { name: 'Continue' });
      const address = addressStep.getByLabel('Your Address');
      await expect(headline).toHaveText('Pick your address');
      await expect(address).toBeFocused();
      await expect(address).toHaveValue('ivolindqvist');
      await expect(next).toBeEnabled();
      expect((await headline.boundingBox())?.y).toBe(before?.y);
      expect((await next.boundingBox())?.y).toBe(answerTop);
      await testInfo.attach(`address-step-${width}`, {
        body: await page.screenshot(),
        contentType: 'image/png',
      });

      await address.fill('taken');
      await expect(addressStep).toHaveAttribute('data-address-state', 'taken');
      await next.click();
      await expect(headline).toHaveText('Pick your address');
      // The press animation settles back to the same place.
      await expect
        .poll(async () => (await next.boundingBox())?.y)
        .toBe(answerTop);
      await addressStep.getByRole('button', { name: 'taken2' }).click();
      await expect(address).toHaveValue('taken2');
      await expect(next).toBeEnabled();

      await page.getByTestId('onboarding-step-back').click();
      await expect(headline).toHaveText('Is this you?');
      await page.getByTestId('onboarding-step-back').click();
      await expect(
        page.getByRole('combobox', { name: 'Who are you?' })
      ).toHaveValue('Test Artist');

      // Step 4 sits behind sign-up, so its fixture stands in here.
      await page.goto('/renders/onboarding/live');
      await expect(headline).toHaveText('Your page is live');
      expect((await headline.boundingBox())?.y).toBe(before?.y);
    });
  }

  test('a failed first pick pauses on step 1 without leaking the server error', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 615, height: 407 });
    await mockOnboardingChat(page);
    await page.unroute('**/api/chat');
    await mockOnboardingChatFailure(page);
    await page.goto('/start', { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);

    await pickOnStepOne(page, 'Test Artist');

    await expect(page.getByTestId('onboarding-who-step')).toBeVisible();
    const alert = page.getByRole('alert').filter({ hasText: 'Message paused' });
    await expect(alert).toBeVisible();
    await expect(alert).not.toContainText(
      'Authentication service is initializing'
    );
    await expect(
      page.getByRole('button', { name: 'Retry message' })
    ).toBeVisible();
  });

  test('a step 1 pick confirms the artist and hides tool internals', async ({
    page,
  }) => {
    const consoleFailures = collectConsoleFailures(page);
    const getChatRequestCount = await mockOnboardingChat(page);

    await page.goto('/start', { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);
    await pickOnStepOne(page, 'Test Artist');

    await expect(page.getByTestId('onboarding-artist-confirmed')).toHaveCount(
      0
    );
    const step = page.getByTestId('onboarding-music-step');
    await expect(step.getByText('Test Artist', { exact: true })).toBeVisible();
    await step.getByRole('button', { name: 'That’s Me' }).click();
    await expect(step).toHaveCount(0);
    await expect(
      page.getByText('Pulled you up. 12.3K Spotify followers')
    ).toBeVisible();

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toContain('searchSpotifyArtist');
    expect(bodyText).not.toContain('confirmSpotifyArtist');
    expect(bodyText).not.toContain('recordInterviewSignal');
    expect(bodyText).not.toContain('open.spotify.com');
    expect(getChatRequestCount()).toBe(1);

    const cookies = await page.context().cookies();
    expect(
      cookies.some(cookie => cookie.name === 'jovie_onboarding_session')
    ).toBe(true);
    expect(
      relevantConsoleFailures(consoleFailures),
      `Unexpected /start console failures: ${consoleFailures.join('\n')}`
    ).toEqual([]);
  });
});

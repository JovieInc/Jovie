import type { Page } from '@playwright/test';
import { expect, test } from './setup';
import { waitForHydration } from './utils/smoke-test-utils';

test.use({ storageState: { cookies: [], origins: [] }, colorScheme: 'dark' });

const artist = {
  id: '0123456789abcdefghijkl',
  name: 'Ivo Lindqvist',
  url: 'https://open.spotify.com/artist/0123456789abcdefghijkl',
  followers: 12300,
  popularity: 48,
  genres: [],
};
const email = 'nora@example.com';

async function expectFrame(page: Page, title: string, center: number) {
  const heading = page.getByTestId('onboarding-step-headline');
  await expect(heading).toHaveText(title);
  await expect(page.getByTestId('onboarding-step-back')).toBeVisible();
  await expect(page.getByTestId('onboarding-composer-dock')).toHaveCount(0);
  await expect(
    page.getByRole('region', { name: 'Onboarding Conversation' })
  ).toHaveCount(0);
  await expect(
    page.getByText(/Save your spot|Reserve @|Instagram|TikTok|Audience/i)
  ).toHaveCount(0);
  await expect
    .poll(() =>
      heading.evaluate(el => {
        const r = el.getBoundingClientRect();
        return r.top + r.height / 2;
      })
    )
    .toBeGreaterThanOrEqual(center - 1);
  const box = await heading.boundingBox();
  expect(Math.abs(box!.y + box!.height / 2 - center)).toBeLessThanOrEqual(1);
  const frame = page.getByTestId('onboarding-step-frame');
  const scrollers = await frame
    .locator('*')
    .evaluateAll(
      nodes =>
        nodes.filter(
          node =>
            /auto|scroll/.test(getComputedStyle(node).overflowY) &&
            node.scrollHeight > node.clientHeight
        ).length
    );
  expect(scrollers).toBeLessThanOrEqual(1);
  const tooSmall = await frame
    .locator('button:visible, a:visible, input:not([tabindex="-1"]):visible')
    .evaluateAll(nodes =>
      nodes
        .filter(node => !node.closest('[inert]'))
        .flatMap(node => {
          const rect = node.getBoundingClientRect();
          return Math.min(rect.width, rect.height) < 44
            ? [
                {
                  name: node.getAttribute('aria-label') ?? node.textContent,
                  w: rect.width,
                  h: rect.height,
                },
              ]
            : [];
        })
    );
  expect(tooSmall).toEqual([]);
}

async function expectSingleDigits(page: Page, digits: string) {
  const boxes = page.locator('fieldset > div');
  await expect(boxes.locator('span.absolute')).toHaveText([...digits]);
  const inputs = boxes.locator('input');
  await expect(inputs).toHaveCount(6);
  for (const field of await inputs.all())
    await expect(field).toHaveCSS('opacity', '0');
}

async function mockJourney(page: Page, matched: boolean) {
  const handle = matched ? 'ivolindqvist' : 'noravale';
  const kind = matched ? 'instant_access' : 'waitlist';
  const events: string[] = [];
  const user = {
    id: 'test-nora',
    name: 'Nora Vale',
    email,
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  let signedIn = false;
  let claimCount = 0;
  let authenticated = 0;
  const messages: unknown[] = [];
  await page.route('**/api/spotify/search**', route =>
    route.fulfill({
      json: matched ? [artist] : [{ ...artist, name: 'Nora Vane' }],
    })
  );
  await page.route('**/api/handle/check**', route =>
    route.fulfill({
      json: {
        handle:
          new URL(route.request().url()).searchParams.get('handle') ?? handle,
        available: true,
      },
    })
  );
  await page.route('**/api/chat', route => {
    const turn = route.request().postDataJSON().messages.at(-1);
    const confirmed = turn.metadata.onboardingEvent === 'handle_confirmed';
    const address = confirmed ? turn.metadata.handle : handle;
    if (!confirmed && !matched)
      expect(turn.metadata.scratchName).toBe('Nora Vale');
    const tools: [string, Record<string, unknown>][] = confirmed
      ? [
          ['checkHandle', { action: 'handle_confirmed', handle: address }],
          [
            'proposeNextStep',
            {
              action: 'propose_next_step',
              claimHandle: address,
              decision: {
                kind,
                goldenPathHold: matched
                  ? undefined
                  : 'hold_golden_path_not_green',
                rationale: 'fixture',
                score: matched ? 80 : 0,
              },
            },
          ],
        ]
      : [
          matched
            ? [
                'confirmSpotifyArtist',
                {
                  action: 'spotify_artist_confirmed',
                  spotifyArtistId: artist.id,
                  artist,
                },
              ]
            : [
                'searchSpotifyArtist',
                { action: 'spotify_skipped', scratchName: 'Nora Vale' },
              ],
          ['checkHandle', { action: 'check_handle', handle }],
        ];
    const messageId = 'assistant:' + turn.id;
    const chunks: unknown[] = [
      { type: 'start', messageId },
      { type: 'start-step' },
    ];
    const parts = tools.map(([toolName, output]) => {
      const toolCallId = messageId + toolName;
      chunks.push(
        { type: 'tool-input-available', toolCallId, toolName, input: {} },
        { type: 'tool-output-available', toolCallId, output }
      );
      return {
        type: 'tool-' + toolName,
        toolCallId,
        state: 'output-available',
        input: {},
        output,
      };
    });
    messages.push(turn, { role: 'assistant', id: messageId, parts });
    chunks.push(
      { type: 'finish-step' },
      { type: 'finish', finishReason: 'stop' }
    );
    return route.fulfill({
      contentType: 'text/event-stream',
      body:
        chunks.map(c => 'data: ' + JSON.stringify(c) + '\n\n').join('') +
        'data: [DONE]\n\n',
    });
  });
  await page.route('**/api/journey/step', route => {
    const data = route.request().postDataJSON();
    if (data.outcome !== 'error')
      events.push(
        data.reason === 'waitlist' ? 'waitlist_decision_rendered' : data.step
      );
    return route.fulfill({ status: 204 });
  });
  await page.route('**/api/auth/email-otp/send-verification-otp**', route =>
    route.fulfill({ json: { success: true } })
  );
  await page.route('**/api/auth/sign-in/email-otp**', async route => {
    const body = route.request().postDataJSON();
    expect(body.email).toBe(email);
    if (body.otp !== '424242')
      return route.fulfill({
        status: 400,
        json: { code: 'INVALID_OTP', message: 'Incorrect code' },
      });
    await expect(page.getByLabel('Digit 1 of 6')).toBeDisabled();
    await expectSingleDigits(page, body.otp);
    signedIn = true;
    authenticated++;
    return route.fulfill({ json: { user, token: 'test-session' } });
  });
  await page.route('**/api/auth/get-session**', route =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(
        signedIn
          ? {
              user,
              session: {
                id: 'test-session',
                userId: user.id,
                expiresAt: new Date(Date.now() + 3600000),
              },
            }
          : null
      ),
    })
  );
  await page.route('**/api/onboarding/conversation', route =>
    route.fulfill({
      json: {
        identityId: signedIn ? user.id : null,
        conversationId: 'fixture',
        messages,
        owned: false,
      },
    })
  );
  await page.route('**/api/onboarding/claim', route => {
    expect(signedIn).toBe(true);
    claimCount++;
    return route.fulfill({
      json: matched
        ? { claimed: 1, readyForCheckout: true }
        : {
            claimed: 1,
            waitlist: { entryId: 'test-entry', status: 'pending' },
          },
    });
  });
  return async () => {
    await expect.poll(() => claimCount).toBe(1);
    expect(authenticated).toBe(1);
    for (const step of [
      'auth_start',
      'chat_completed',
      matched ? 'qualified' : 'waitlist_decision_rendered',
    ]) {
      expect(
        events.filter(event => event === step),
        step
      ).toHaveLength(1);
    }
    if (!matched)
      await expect
        .poll(() => events.filter(event => event === 'claim_complete'))
        .toHaveLength(1);
  };
}

for (const width of [390, 1440]) {
  for (const matched of [true, false]) {
    test(
      'save by email at ' +
        width +
        ' for ' +
        (matched ? 'a matched musician' : 'an unlisted name'),
      async ({ page }, testInfo) => {
        await page.setViewportSize({
          width,
          height: width === 390 ? 844 : 900,
        });
        const verify = await mockJourney(page, matched);
        await page.goto('/start', { waitUntil: 'domcontentloaded' });
        await waitForHydration(page);
        const who = page.locator('[data-onboarding-who-input]');
        await expect(who).toBeEditable();
        const head = await page
          .getByTestId('onboarding-step-headline')
          .boundingBox();
        const center = head!.y + head!.height / 2;
        await who.fill(matched ? artist.name : 'Nora Vale');
        await expect(
          matched
            ? page.getByRole('option').first()
            : page.getByText(/new here/i)
        ).toBeVisible();
        await who.press('Enter');
        if (matched) {
          await expectFrame(page, 'Is this you?', center);
          await page.getByTestId('onboarding-music-confirm').click();
        }
        const next = page.getByTestId('onboarding-confirm-handle');
        await expect(next).toBeEnabled();
        await expectFrame(page, 'Pick your address', center);
        await next.click();
        const back = page.getByTestId('onboarding-step-back');
        const frame = async (title: string) => {
          await expectFrame(page, title, center);
          await testInfo.attach(title + '-' + width, {
            body: await page.screenshot(),
            contentType: 'image/png',
          });
        };
        await expect(page.locator('[data-auth-email-method]')).toBeEnabled();
        const google = page.locator('[data-auth-provider-slot="google"]');
        await expect(google.locator('img')).toHaveJSProperty('complete', true);
        await expect
          .poll(() =>
            google
              .locator('img')
              .evaluate(el => (el as HTMLImageElement).naturalWidth)
          )
          .toBeGreaterThan(0);
        const position = await google.boundingBox();
        await frame('Save your page');
        await expect(page.locator('#auth-email')).toHaveCount(0);
        await expect(
          page.getByText(
            /Signup checks are on hold|Save your spot|Optional, does not change signup|Add Instagram|Share Audience Size|Reserve @|Reply to Jovie/i
          )
        ).toHaveCount(0);
        await expect(
          page
            .locator('.system-b-onboarding-step-heading')
            .getByText('Signups are paused for a health check', { exact: true })
        ).toHaveCount(matched ? 0 : 1);
        await expect(
          page.locator('[data-auth-provider-slot="google"] .auth-provider-face')
        ).toHaveCSS('border-width', '0px');
        await expect(
          page.locator('[data-auth-provider-slot="apple"] .auth-provider-face')
        ).toHaveCSS('border-width', '0px');
        const preview = page.getByTestId('onboarding-live-page');
        await expect(preview).toBeVisible();
        await expect(preview.locator('img')).toHaveCount(0);
        await expect(preview.getByText('Get Updates')).toHaveCSS(
          'height',
          '34px'
        );
        await back.click();
        await expect(next).toBeEnabled();
        await next.click();
        await page.route('**/api/auth/sign-in/social**', route =>
          route.fulfill({
            status: 503,
            json: { code: 'PROVIDER_UNAVAILABLE', message: 'Unavailable' },
          })
        );
        await page
          .getByRole('button', { name: 'Continue with Google' })
          .click();
        await expect(
          page.locator('.system-b-onboarding-step-heading [role=alert]')
        ).toHaveText('That didn’t work. Try again or use email');
        await expect.poll(() => google.boundingBox()).toEqual(position);
        const openEmail = page.getByRole('button', {
          name: 'Continue with email',
        });
        await openEmail.click();
        await frame('What’s your email?');
        const input = page.getByLabel('Email', { exact: true });
        await expect(input).toBeFocused();
        await expect(input).toHaveCSS(
          'font-size',
          width === 390 ? '24px' : '28px'
        );
        await back.click();
        await openEmail.click();
        const send = async () => {
          await page.getByLabel('Email', { exact: true }).fill(email);
          await page
            .getByRole('button', { name: 'Send Code', exact: true })
            .click();
        };
        await send();
        await frame('Check your email');
        const positions = await page
          .locator('fieldset > div')
          .evaluateAll(boxes =>
            boxes.map(box => box.getBoundingClientRect().x)
          );
        expect(positions).toHaveLength(6);
        for (const [index, x] of positions.entries())
          expect(x - positions[0]).toBe(index * 38);
        await back.click();
        await send();
        const first = page.getByLabel('Digit 1 of 6');
        await first.pressSequentially('111');
        await expectSingleDigits(page, '111');
        await page.keyboard.type('111');
        await expect(
          page.getByText('That code didn’t match. Use the newest email')
        ).toBeVisible();
        await expect(first).toBeFocused();
        for (const digit of await page.locator('fieldset input').all())
          await expect(digit).toHaveValue('');
        await first.pressSequentially('424242');
        await verify();
      }
    );
  }
}

for (const width of [390, 1440]) {
  for (const scenario of ['edit address', 'retry claim']) {
    test(scenario + ' at ' + width, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await mockJourney(page, false);
      await page.goto('/start', { waitUntil: 'domcontentloaded' });
      await waitForHydration(page);
      const who = page.locator('[data-onboarding-who-input]');
      await who.fill('Nora Vale');
      await expect(page.getByText(/new here/i)).toBeVisible();
      await who.press('Enter');
      const next = page.getByTestId('onboarding-confirm-handle');
      await next.click();
      const save = page.locator('[data-onboarding-save]');
      await expect(save).toBeVisible();
      if (scenario === 'edit address') {
        const back = page.getByTestId('onboarding-step-back');
        await back.click();
        const input = page.getByLabel('Your Address', { exact: true });
        await input.fill('noravalemusic');
        await next.click();
        await expect(
          save.getByText('jov.ie/noravalemusic', { exact: true }).first()
        ).toBeVisible();
        await back.click();
        await expect(input).toHaveValue('noravalemusic');
        return;
      }
      const results = [
        { claimed: 0 },
        { errorCode: 'CLAIM_FAILED' },
        { waitlistIntakeRequired: true },
        { errorCode: 'SPOTIFY_IDENTITY_CONFLICT' },
      ];
      await page.route('**/api/onboarding/claim', route => {
        const json = results.shift();
        return route.fulfill({
          status: json?.errorCode === 'CLAIM_FAILED' ? 503 : 200,
          json,
        });
      });
      await save.getByRole('button', { name: 'Continue with email' }).click();
      await page.getByLabel('Email', { exact: true }).fill(email);
      await page
        .getByRole('button', { name: 'Send Code', exact: true })
        .click();
      await page.getByLabel('Digit 1 of 6').pressSequentially('424242');
      for (const status of ['no-op', 'error', 'intake-required']) {
        await expect(save).toHaveAttribute('data-claim-status', status);
        await expect(
          page
            .getByText(/reply below|refresh this page/i)
            .filter({ visible: true })
        ).toHaveCount(0);
        await save.getByRole('button', { name: 'Try Again' }).click();
      }
      await expect(save).toHaveAttribute(
        'data-claim-status',
        'identity-conflict'
      );
      await expect(
        save.getByRole('button', { name: 'Switch Account' })
      ).toBeEnabled();
      await expect(
        save.getByRole('button', { name: 'Start Over' })
      ).toBeEnabled();
      expect(results).toHaveLength(0);
      const action = width === 390 ? 'logout' : 'restart';
      const request = page.waitForRequest(
        req =>
          req.method() === 'POST' &&
          new URL(req.url()).pathname === '/api/onboarding/conversation'
      );
      await save
        .getByRole('button', {
          name: action === 'logout' ? 'Switch Account' : 'Start Over',
        })
        .click();
      expect((await request).postDataJSON()).toEqual({
        action,
        identityId: 'test-nora',
        conversationId: 'fixture',
      });
    });
  }
}

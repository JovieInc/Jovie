import type { Page } from '@playwright/test';
import { expect, test } from './setup';
import {
  artist,
  email,
  expectSingleDigits,
  mockJourney,
} from './utils/save-page-journey';
import { waitForHydration } from './utils/smoke-test-utils';

test.use({ storageState: { cookies: [], origins: [] }, colorScheme: 'dark' });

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
        // An initial 503 and its automatic retry must both fail to show Try Again.
        { errorCode: 'CLAIM_FAILED' },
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

async function openSavePage(page: Page, width: number) {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  const verify = await mockJourney(page, false, false);
  await page.goto('/start', { waitUntil: 'domcontentloaded' });
  await waitForHydration(page);
  const who = page.locator('[data-onboarding-who-input]');
  await who.fill('Nora Vale');
  await expect(page.getByText(/new here/i)).toBeVisible();
  await who.press('Enter');
  await page.getByLabel('Your Address', { exact: true }).fill('noravalemusic');
  await page.getByTestId('onboarding-confirm-handle').click();
  const save = page.locator('[data-onboarding-save]');
  await expect(
    save.getByText('jov.ie/noravalemusic', { exact: true }).first()
  ).toBeVisible();
  await expect(save.locator('[data-auth-email-method]')).toBeEnabled();
  return { save, verify };
}

for (const width of [390, 1440]) {
  test(
    'accepted code retries only the session at ' + width,
    async ({ page }, info) => {
      const { save, verify } = await openSavePage(page, width);
      await expect(
        save.getByRole('button', { name: 'Continue with Google' })
      ).toBeVisible();
      let sends = 0,
        attempts = 0,
        claims = 0;
      page.on('request', request => {
        const path = new URL(request.url()).pathname;
        if (path.endsWith('/send-verification-otp')) sends++;
        if (path.endsWith('/sign-in/email-otp')) attempts++;
        if (path.endsWith('/onboarding/claim')) claims++;
      });
      await save.getByRole('button', { name: 'Continue with email' }).click();
      await page
        .getByRole('textbox', { name: 'Email', exact: true })
        .fill(email);
      await page
        .getByRole('button', { name: 'Send Code', exact: true })
        .click();
      const digit = page.getByLabel('Digit 1 of 6');
      await expect(digit).toBeEditable();
      let stalled = true;
      await page.route('**/api/auth/get-session**', route => {
        if (!stalled) return route.fallback();
        if (width === 1440)
          return route.fulfill({
            contentType: 'application/json',
            body: 'null',
          });
      });
      await digit.pressSequentially('424242');
      const retry = save.getByRole('button', { name: 'Try Again' });
      await expect(retry).toBeEnabled({ timeout: 15000 });
      await expect(
        save.getByText('jov.ie/noravalemusic', { exact: true }).first()
      ).toBeVisible();
      expect(claims).toBe(0);
      await info.attach('refresh-' + width, {
        body: await page.screenshot({
          style: 'nextjs-portal { display:none }',
          path: info.outputPath('refresh-' + width + '.png'),
        }),
        contentType: 'image/png',
      });
      stalled = false;
      await retry.click();
      await verify();
      expect([sends, attempts, claims]).toEqual([1, 1, 1]);
    }
  );
  for (const browser of ['Instagram 350.0', 'musical_ly_38.0 TikTok']) {
    test.describe(browser + ' at ' + width, () => {
      test.use({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 ' +
          browser,
      });
      test('embedded sign-up leads with email', async ({ page }, info) => {
        const { save } = await openSavePage(page, width);
        await expect(save.getByRole('button', { name: /Google/i })).toHaveCount(
          0
        );
        await expect(
          save.getByRole('button', { name: 'Continue with Apple' })
        ).toBeVisible();
        const first = save.getByRole('button').first();
        await expect(first).toHaveAccessibleName('Continue with email');
        await info.attach('email-' + width, {
          body: await page.screenshot({
            style: 'nextjs-portal { display:none }',
            path: info.outputPath('email-' + width + '.png'),
          }),
          contentType: 'image/png',
        });
        await first.click();
        await expect(
          page.getByRole('textbox', { name: 'Email', exact: true })
        ).toBeEditable();
      });
    });
  }
}

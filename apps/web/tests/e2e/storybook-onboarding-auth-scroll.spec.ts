import { expect, type Page, test } from '@playwright/test';
import {
  inspectEssentialViewport,
  waitForStableGeometry,
} from './helpers/golden-path-keyframes';

const transcriptSelector = '[aria-label="Onboarding Conversation"]';
const emailSelector = '#auth-email';
const sendSelector =
  '[data-auth-email-code-step="email"] button[type="submit"]';
const composerSelector = '[aria-label="Chat Message Input"]';

async function openSignup(page: Page, story: string) {
  await page.goto(
    `/iframe.html?id=features-onboarding-onboardingshell--${story}&viewMode=story`,
    { waitUntil: 'domcontentloaded' }
  );
  await expect(page.locator(sendSelector)).toBeEnabled({ timeout: 60_000 });
  await expect(page.getByTestId('onboarding-composer-dock')).toBeVisible();
  await waitForStableGeometry(page, emailSelector);
}

async function tabTo(page: Page, selector: string) {
  // Enter through the transcript's real keyboard entry point. No forced click
  // or scripted scroll can conceal a control behind the composer.
  await page.locator(transcriptSelector).focus();
  for (let count = 0; count < 24; count++) {
    await page.keyboard.press('Tab');
    if (
      await page.locator(selector).evaluate(el => el === document.activeElement)
    )
      return;
  }
  await expect(page.locator(selector)).toBeFocused();
}

for (const story of ['waitlist-signup', 'instant-signup']) {
  test(`${story} keeps the initial email path above the composer at 1280x720`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await openSignup(page, story);
    await testInfo.attach('initial-signup.png', {
      body: await page.screenshot(),
      contentType: 'image/png',
    });
    expect(
      await inspectEssentialViewport(page, [
        '[data-onboarding-auth-anchor] h1',
        '[data-testid="onboarding-post-keep-enrichment"]',
        emailSelector,
        sendSelector,
        composerSelector,
      ])
    ).toEqual({ supported: true, findings: [] });
  });

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 615, height: 407 },
  ]) {
    test(`${story} preserves keyboard signup and the chat draft at ${viewport.width}x${viewport.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.addInitScript(() => {
        let attempts = 0;
        // The real Better Auth client uses the preview's API seam. These
        // synthetic responses send no mail and never create an account.
        Object.assign(window, {
          __jovieApiMock: ({ url }: { url: URL }) => {
            if (url.pathname !== '/api/auth/email-otp/send-verification-otp')
              return undefined;
            attempts += 1;
            return attempts === 1
              ? Response.json({ message: 'Too many requests' }, { status: 429 })
              : Response.json({ success: true });
          },
        });
      });
      await openSignup(page, story);
      const composer = page.locator(composerSelector);
      await composer.fill('Keep this draft while I sign up');
      await tabTo(page, emailSelector);
      await waitForStableGeometry(page, emailSelector);
      expect(await inspectEssentialViewport(page, [emailSelector])).toEqual({
        supported: true,
        findings: [],
      });
      await page.keyboard.type('artist@example.com');
      await page.keyboard.press('Tab');
      await expect(page.locator(sendSelector)).toBeFocused();
      expect(await inspectEssentialViewport(page, [sendSelector])).toEqual({
        supported: true,
        findings: [],
      });
      await page.keyboard.press('Enter');
      await expect(
        page.locator('[data-auth-email-code-step="email"]').getByRole('alert')
      ).toBeVisible();
      await expect(page.locator(emailSelector)).toHaveValue(
        'artist@example.com'
      );
      await tabTo(page, sendSelector);
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('otp-autofill-input')).toBeVisible();
      await expect(composer).toHaveValue('Keep this draft while I sign up');
      expect(await inspectEssentialViewport(page, [composerSelector])).toEqual({
        supported: true,
        findings: [],
      });
    });
  }
}

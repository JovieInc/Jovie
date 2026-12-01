import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import type { StoryFinishedPayload } from 'storybook/internal/core-events';

declare global {
  interface Window {
    __onboardingStoryResult?: StoryFinishedPayload;
  }
}

async function openStory(page: Page, story: string) {
  await page.addInitScript(() => {
    const attach = () => {
      const channel = (
        window as Window & {
          __STORYBOOK_ADDONS_CHANNEL__?: {
            on: (
              event: string,
              listener: (result: StoryFinishedPayload) => void
            ) => void;
          };
        }
      ).__STORYBOOK_ADDONS_CHANNEL__;
      if (!channel) return setTimeout(attach, 5);
      channel.on('storyFinished', result => {
        window.__onboardingStoryResult = result;
      });
    };
    attach();
  });
  await page.goto(`/iframe.html?id=${story}&viewMode=story`, {
    waitUntil: 'domcontentloaded',
  });
  // The story's own keyboard play must finish before this second driver acts.
  await expect
    .poll(() => page.evaluate(() => window.__onboardingStoryResult?.storyId), {
      timeout: 60_000,
    })
    .toBe(story);
  expect(
    await page.evaluate(() => window.__onboardingStoryResult)
  ).toMatchObject({ storyId: story, status: 'success' });
}

test('profile peek exposes pending disclosure before the drawer is ready', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(
    page,
    'features-onboarding-onboardingprofilepeekstrip--loading-preview'
  );
  const trigger = page.getByRole('button', { name: /^Open Profile Preview:/ });
  await expect(trigger).toHaveAttribute('aria-busy', 'true');
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(trigger).toHaveText(/Opening…/);
  await expect(
    page.getByTestId('onboarding-mobile-profile-preview')
  ).toHaveCount(0);
});

test('offline claim keeps cached identity and the unsent draft usable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(
    page,
    'features-onboarding-onboardingprofilepeekstrip--offline-cached-identity'
  );
  const drawer = page.getByTestId('onboarding-mobile-profile-preview');
  await expect(drawer).toHaveAttribute('data-rail-phase', 'open');
  await expect(drawer.getByText('Tim White', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(
    page.getByRole('button', { name: /^Open Profile Preview:/ })
  ).toBeFocused();
  await expect(
    page.getByRole('textbox', { name: 'Chat Message Input' })
  ).toHaveValue('Keep this draft');
  // The settled mobile drawer correctly hides the background from assistive
  // technology. The claim failure is still announced after dismissing it.
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: "We couldn't save your request." })
  ).toBeVisible();
});

for (const [story, name, direction] of [
  [
    'long-content',
    'The Extraordinarily Long Named Midnight Orchestra Collective',
    'ltr',
  ],
  ['rtl-overflow', 'فرقة منتصف الليل', 'rtl'],
]) {
  test(`profile drawer contains ${story} in the real mobile rail`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openStory(
      page,
      `features-onboarding-onboardingprofilepreviewdrawer--${story}`
    );
    const drawer = page.getByTestId('onboarding-mobile-profile-preview');
    await expect(drawer).toHaveAttribute('data-rail-phase', 'open');
    await expect(drawer.getByText(name, { exact: true })).toBeVisible();
    expect(
      await drawer.evaluate(node => node.scrollWidth <= node.clientWidth + 1)
    ).toBe(true);
    await expect(drawer).toHaveCSS('direction', direction);
    await testInfo.attach(`${story}.png`, {
      body: await page.screenshot(),
      contentType: 'image/png',
    });
  });
}

test('intake keeps native keyboard scrolling only while the conversation overflows', async ({
  page,
}) => {
  await page.setViewportSize({ width: 615, height: 407 });
  await openStory(page, 'features-waitlist-waitlistintakechat--ready-to-save');
  const answer = page.getByRole('textbox');
  await expect(answer).toHaveValue('Reach more listeners');
  const conversation = page.getByRole('log', {
    name: 'Access Request Conversation',
  });
  await expect(conversation).toHaveAttribute('tabindex', '0');
  await expect(conversation).toHaveAttribute('aria-live', 'polite');
  await answer.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(conversation).toBeFocused();
  for (const key of ['Home', 'End']) {
    await page.keyboard.press(key);
    await expect
      .poll(() =>
        conversation.evaluate(
          (node, atEnd) =>
            atEnd
              ? Math.abs(node.scrollHeight - node.clientHeight - node.scrollTop)
              : node.scrollTop,
          key === 'End'
        )
      )
      .toBeLessThanOrEqual(1);
  }
  await page.keyboard.press('Tab');
  await expect(answer).toBeFocused();
  await expect(answer).toHaveValue('Reach more listeners');
  const a11y = await new AxeBuilder({ page })
    .include('#storybook-root')
    .analyze();
  expect(a11y.violations).toEqual([]);

  await page.setViewportSize({ width: 1280, height: 1800 });
  await expect(conversation).not.toHaveAttribute('tabindex');
  await expect(
    page.getByRole('complementary', { name: 'Saved Context' })
  ).not.toHaveAttribute('tabindex');
});

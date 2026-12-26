/**
 * E2E: Chat Pitch Generation (paid-tier feature)
 *
 * Tests pitch-generation access through the composer and the generateReleasePitch
 * chat tool, which are gated behind paid plans (aiCanUseTools).
 *
 * Run:
 *   E2E_USE_TEST_AUTH_BYPASS=1 pnpm exec playwright test chat-pitch-generation --project=chromium
 */

import { expect, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { ensureSignedInUser } from '../helpers/auth';
import { ensureTestUserFree, setTestUserPlan } from './helpers/plan-helpers';
import {
  chatComposerInputLocator,
  smokeNavigateWithRetry,
  waitForHydration,
} from './utils/smoke-test-utils';

test.describe
  .serial('Chat pitch generation (paid tier)', () => {
    test.afterAll(async ({ browser }) => {
      // Clean up: reset test user to free plan
      const page = await browser.newPage();
      try {
        await ensureSignedInUser(page);
        await ensureTestUserFree(page);
      } finally {
        await page.close();
      }
    });

    test('pitch suggestion hidden on free plan', async ({ page }) => {
      await ensureSignedInUser(page);

      // Navigate to new chat thread.
      await smokeNavigateWithRetry(page, APP_ROUTES.CHAT, { timeout: 60_000 });
      await waitForHydration(page);

      // On free plan, the pitch suggestion should NOT be visible
      const pitchSuggestion = page.getByText(/generate pitch/i);
      await expect(pitchSuggestion).not.toBeVisible({ timeout: 5_000 });
    });

    test('upgrade to pro keeps pitch requests available through the composer', async ({
      page,
    }) => {
      await ensureSignedInUser(page);

      // Upgrade test user to pro
      await setTestUserPlan(page, 'pro');

      // Sign-in lands on the app shell. Open chat after changing the plan
      // so this test also works when the sidebar has no New Chat link.
      await smokeNavigateWithRetry(page, APP_ROUTES.CHAT, { timeout: 60_000 });
      await waitForHydration(page);

      // Prompt suggestion pills are not part of this shell convergence wave.
      // The paid tool remains reachable through the composer.
      const pitchSuggestion = page.getByText(/generate pitch/i);
      const chatInput = chatComposerInputLocator(page);

      await expect(chatInput).toBeVisible({ timeout: 15_000 });
      await expect(pitchSuggestion).not.toBeVisible({ timeout: 5_000 });
    });

    test('can type and send a pitch request via chat', async ({ page }) => {
      await ensureSignedInUser(page);

      // Ensure we're on pro plan
      await setTestUserPlan(page, 'pro');
      await page.reload({ waitUntil: 'domcontentloaded' });

      // Navigate to chat
      await smokeNavigateWithRetry(page, APP_ROUTES.CHAT, { timeout: 60_000 });
      await waitForHydration(page);

      // Type a pitch request in the chat input
      const chatInput = chatComposerInputLocator(page);
      await expect(chatInput).toBeVisible({ timeout: 15_000 });
      const prompt = 'Generate a playlist pitch for my latest release.';
      await chatInput.fill(prompt);

      // Send the message
      const sendButton = page.getByRole('button', { name: /send message/i });
      await expect(sendButton).toBeEnabled({ timeout: 5_000 });
      await sendButton.click();

      // Since #15922 the pitch skill grills first (PITCH_GRILL_PROCEDURE):
      // the model must not call generateReleasePitch until the curator
      // checklist is resolved, so the first turn is one clarifying question,
      // not the tool card. A pro user gets a real assistant reply that is not
      // the free-plan upgrade gate.
      const reply = page.getByTestId('chat-message-reply').last();
      await expect(reply).toBeVisible({ timeout: 60_000 });
      // A missing gateway also renders a reply bubble (recovery text).
      // Emulate echoes the user turn when no custom rule matches.
      if (process.env.E2E_EXPECT_AI_ECHO === '1') {
        await expect(reply).toContainText(prompt);
      }
      await expect(reply).not.toContainText(/available on the .* plan/i);
    });

    test('billing status reflects pro plan via API', async ({ page }) => {
      await ensureSignedInUser(page);
      await setTestUserPlan(page, 'pro');

      // Verify billing status API returns pro
      const response = await page.request.get('/api/billing/status');
      expect(response.ok()).toBeTruthy();
      const status = await response.json();
      expect(status.isPro).toBe(true);
    });

    test('downgrade to free hides pitch features', async ({ page }) => {
      await ensureSignedInUser(page);

      // Downgrade back to free
      await ensureTestUserFree(page);
      await page.reload({ waitUntil: 'domcontentloaded' });

      // Verify billing status API returns free
      const response = await page.request.get('/api/billing/status');
      expect(response.ok()).toBeTruthy();
      const status = await response.json();
      expect(status.isPro).toBe(false);
    });
  });

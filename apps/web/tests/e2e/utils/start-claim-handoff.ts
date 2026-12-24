import { expect, type Page } from '@playwright/test';
import {
  inspectStartEntryEssentialViewport,
  inspectWhoStepEssentialViewport,
} from './start-entry-layout';

const readHandoff = (page: Page) => ({
  input: page.getByRole('textbox', {
    name: 'Chat message input',
    exact: false,
  }),
  // Once the starter is answered, its open artist question is step 1.
  who: page.getByTestId('onboarding-who-step'),
});

/** Whichever screen the handoff is on keeps every essential control in view. */
export async function expectHandoffEssentials(page: Page) {
  const { input, who } = readHandoff(page);
  await expect(input.or(who)).toBeVisible();
  // The handoff may swap screens between the two reads, so read again.
  await expect(async () => {
    const inspection = (await who.isVisible())
      ? await inspectWhoStepEssentialViewport(page)
      : await inspectStartEntryEssentialViewport(page);
    expect(inspection).toEqual({ supported: true, findings: [] });
  }).toPass({ timeout: 5_000 });
}

/**
 * The starter counts once in any settled state: answered (step 1), sent (its
 * bubble), or held as the draft while verification runs. A reload may cut the
 * first request off, so only answered requests count toward a repeat.
 */
export async function countHandoffStarters(
  page: Page,
  prompt: string,
  answered: number
): Promise<number> {
  const { input, who } = readHandoff(page);
  if (await who.isVisible()) return Math.max(1, answered);
  const sent = await page
    .getByTestId('chat-user-bubble')
    .filter({ hasText: prompt })
    .count();
  if (sent > 0) return sent;
  const draft = await input.inputValue({ timeout: 1000 }).catch(() => '');
  return draft === prompt ? 1 : 0;
}

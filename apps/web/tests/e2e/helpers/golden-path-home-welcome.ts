import { expect, type Locator, type Page } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';

export type BoundingBox = NonNullable<
  Awaited<ReturnType<Locator['boundingBox']>>
>;

/**
 * Open Home and capture the greeting and composer box once both have mounted.
 *
 * `greetsName`, when given, is the name the signed-in identity must be greeted
 * by. The greeting is captured only once it names them: under E2E the chat
 * page renders a stand-in profile ("E2E Chat Smoke") while the dashboard data
 * has no profile yet, and freezing that stand-in as the "initial" greeting
 * made the later swap to the real artist read as the welcome moving (Golden
 * Path run 45436250396: "Good afternoon, UNMARKED." vs the captured stand-in).
 * The no-move assertions downstream keep their full strength from that point.
 */
export async function openHomeWelcome(
  page: Page,
  greetsName?: string
): Promise<{
  initialGreeting: string | null;
  before: BoundingBox | null;
}> {
  // Slow images must not hold the welcome; read it as soon as the DOM is in.
  await page.goto(APP_ROUTES.CHAT, { waitUntil: 'domcontentloaded' });
  // The deferred chat chunk can replace even visible server-rendered markup.
  // Wait for the real composer ref to attach before sampling the welcome.
  const input = page
    .locator(
      '[data-testid="chat-composer-surface"][data-interactive-ready="true"]'
    )
    .getByRole('textbox', { name: 'Chat message input', exact: false })
    .first();
  await expect(input).toBeVisible({ timeout: 15_000 });
  const heading = page.getByTestId('chat-empty-state-greeting-text');
  await expect(heading).toBeVisible();
  if (greetsName) await expect(heading).toContainText(greetsName);
  const initialGreeting = await heading.textContent();
  // boundingBox may read between renders, so keep polling the mounted input.
  let before: BoundingBox | null = null;
  await expect
    .poll(
      async () => {
        before = await input.boundingBox();
        return before;
      },
      { timeout: 15_000, message: 'mounted composer box' }
    )
    .not.toBeNull();
  return { initialGreeting, before };
}

export function measureHomeGreetingCenter(page: Page) {
  return page.evaluate(() => {
    const group = document.querySelector(
      '[data-testid="chat-empty-state-greeting-region"]'
    );
    const usable = document.querySelector(
      '[data-testid="chat-empty-state-above-scroll"]'
    );
    if (!group || !usable) return null;
    const box = group.getBoundingClientRect(),
      region = usable.getBoundingClientRect();
    const style = getComputedStyle(usable);
    const top = region.top + parseFloat(style.paddingTop),
      bottom = region.bottom - parseFloat(style.paddingBottom);
    return {
      delta: Math.abs((box.top + box.bottom) / 2 - (top + bottom) / 2),
      tolerance: Math.max(4, (bottom - top) * 0.02),
    };
  });
}

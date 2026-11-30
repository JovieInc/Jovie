import { expect, type Locator, type Page } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { waitForStableGeometry } from './golden-path-geometry';
import { summarizeKeyframeErrors } from './golden-path-keyframes';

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
  const heading = page.getByTestId('chat-empty-state-greeting-text');
  await expect(heading).toBeVisible();
  if (greetsName) await expect(heading).toContainText(greetsName);
  const initialGreeting = await heading.textContent();
  // The composer is a client-shell surface: the greeting is server-rendered,
  // but the composer mounts on hydration, which can land after this read on a
  // contended runner. boundingBox() does not wait, so wait for the composer
  // itself (Golden Path run 43276711590, job 131387101056, 2026-11-12).
  const input = page
    .getByRole('textbox', { name: 'Chat message input', exact: false })
    .first();
  await expect(input).toBeVisible();
  // The deferred chat chunk (JOV-10150) swaps the server-rendered welcome for
  // the loading body and back while the chunk loads, and that swap can land
  // between the visibility check and a single boundingBox() read, which does
  // not retry: the box came back null on main pushes 3e772d62c and 875bd2e98
  // (runs 43645152882 and 43647984362, 2026-11-14). Read the box through a
  // retrying poll so it is captured from the mounted composer; every
  // downstream assertion keeps its full strength.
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

/** Report fixed route categories and shell markers when the composer disappears. */
export async function waitForHomeComposer(page: Page) {
  try {
    await waitForStableGeometry(page, '[data-testid="chat-composer-surface"]');
  } catch (error) {
    const location = new URL(page.url());
    // Project only route identifiers from the checked-in table. Dynamic
    // path segments and URL values can contain account or session data.
    const knownRoute = Object.entries(APP_ROUTES).find(
      ([, path]) => path === location.pathname
    )?.[0];
    const route =
      knownRoute ??
      (location.pathname.startsWith(`${APP_ROUTES.CHAT}/`)
        ? 'CHAT_THREAD'
        : location.pathname.startsWith(`${APP_ROUTES.ONBOARDING}/`)
          ? 'ONBOARDING_SUBROUTE'
          : 'OTHER');
    const markers = await page
      .evaluate(() =>
        [
          'chat-loading',
          'chat-error-state',
          'chat-profile-error-state',
          'chat-empty-state-greeting-text',
          'chat-composer-surface',
        ].filter(id => document.querySelector(`[data-testid="${id}"]`) !== null)
      )
      .catch(() => null);
    console.info(
      'Home welcome state after geometry failure',
      JSON.stringify({
        route,
        loopback: ['localhost', '127.0.0.1', '[::1]'].includes(
          location.hostname
        ),
        fromOnboarding: location.searchParams.get('from') === 'onboarding',
        markers,
        clientErrors: summarizeKeyframeErrors(page),
      })
    );
    throw error;
  }
}

/** Measure the greeting against the usable part of its scroll region. */
export function measureWelcomeCenter(page: Page) {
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

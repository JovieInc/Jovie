import { expect, type Locator, type Page } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';

export async function installHomeInsight(page: Page) {
  const insight = {
    id: 'home-tip-fixture',
    insightType: 'tip_hotspot',
    category: 'revenue',
    priority: 'high',
    title: '27 tip link clicks, zero tips completed',
    description: '',
    actionSuggestion: 'Close the conversion gap.',
    confidence: '0.90',
    status: 'active',
    periodStart: new Date(Date.now() - 86_400_000).toISOString(),
    periodEnd: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  };
  await page.route('**/api/insights/summary', route =>
    route
      .fulfill({
        json: {
          insights: [insight],
          totalActive: 1,
          lastGeneratedAt: new Date().toISOString(),
        },
      })
      .catch(() => {})
  );
  return insight;
}

export type BoundingBox = NonNullable<
  Awaited<ReturnType<Locator['boundingBox']>>
>;

const greetingId = 'chat-empty-state-greeting-text';

export function homeGreeting(page: Page) {
  return page
    .getByTestId('app-shell-scroll')
    .filter({ visible: true })
    .getByTestId(greetingId)
    .filter({ visible: true });
}

export async function expectOneHomeGreeting(page: Page) {
  await expect(homeGreeting(page)).toBeVisible();
  // A second painted copy outside the active shell is still a product bug.
  const visible = page.getByTestId(greetingId).filter({ visible: true });
  expect(
    await visible.count(),
    'exactly one visible Home greeting across the page'
  ).toBe(1);
}

/**
 * Open Home and capture the greeting and composer box once both have mounted.
 *
 * `greetsName`, when given, is the name the signed-in identity must be greeted
 * by. The greeting is captured only once it names them: under E2E the chat
 * page renders a stand-in profile ("Ivo Lindqvist", handle e2e-chat-smoke) while the dashboard data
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
    .getByTestId('app-shell-scroll')
    .filter({ visible: true })
    .locator(
      '[data-testid="chat-composer-surface"][data-interactive-ready="true"]'
    )
    .getByRole('textbox', { name: 'Chat message input', exact: false })
    .filter({ visible: true });
  await expect(input).toBeVisible({ timeout: 15_000 });
  const heading = homeGreeting(page);
  await expectOneHomeGreeting(page);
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

/**
 * Home pins the greeting just above the docked composer (MDF-020). It used to
 * center in the canvas, which left a large void between the greeting and the
 * composer it introduces, so the contract is the gap from the greeting's bottom
 * edge to the composer dock's top edge: never negative (the greeting must not
 * ride over the composer) and never larger than the dock's own spacing.
 *
 * Measuring the gap — not the distance to the canvas center — is what catches
 * the regression that shipped: a full-bleed region with `min-h-full` on the
 * greeting group stretches the group and strands the greeting at the canvas
 * top, which no `mt-auto` assertion on a class list can see.
 */
export function measureHomeGreetingPlacement(page: Page) {
  return page.evaluate(() => {
    const visible = (selector: string) =>
      Array.from(document.querySelectorAll(selector)).find(
        el => el.getClientRects().length > 0
      );
    const group = visible('[data-testid="chat-empty-state-greeting-region"]');
    const dock = visible('[data-testid="chat-empty-state-centered-composer"]');
    if (!group || !dock) return null;
    const box = group.getBoundingClientRect(),
      dockBox = dock.getBoundingClientRect();
    return {
      gapToComposer: Math.round((dockBox.top - box.bottom) * 100) / 100,
      tolerance: 48,
    };
  });
}

/**
 * Independent deliberate red for the placement contract: float the greeting
 * off the dock without touching a word of its content and require the contract
 * to fail. A contract that stays green here is measuring nothing. Restores the
 * group's exact inline style so the following geometry stages stay honest.
 */
export async function expectDisplacedGreetingIsRed(page: Page) {
  const group = page
    .locator('[data-empty-chat-suggestions]')
    .filter({ visible: true });
  const previousStyle = await group.getAttribute('style');
  await group.evaluate(element => {
    (element as HTMLElement).style.transform = 'translateY(-200px)';
  });
  try {
    const displaced = await measureHomeGreetingPlacement(page);
    expect(displaced).not.toBeNull();
    if (displaced)
      expect(
        displaced.gapToComposer,
        'a greeting floated off the dock must break the placement contract'
      ).toBeGreaterThan(displaced.tolerance);
  } finally {
    await group.evaluate((element, style) => {
      if (style === null) element.removeAttribute('style');
      else element.setAttribute('style', style);
    }, previousStyle);
  }
}

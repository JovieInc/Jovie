/**
 * Feel scenarios: whole interaction flows on the surfaces people touch most,
 * driven the way a person drives them (real keystrokes, wheel scrolls, clicks),
 * not with fill() or programmatic scrolling. Each scenario names the elements
 * that must hold still while it runs, and the budget its interactions belong
 * to in scripts/performance-interaction-manifest.ts.
 *
 * Adding a jank you found: add the flow here (or extend one), run
 * `pnpm --filter @jovie/web feel:measure`, then `feel:baseline` and commit the
 * baseline. The scenario then guards that flow on every UI pull request.
 */
import type { Page } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { INTERACTION_CLASS_BUDGETS } from '@/scripts/performance-interaction-manifest';

export type FeelPlatform = 'desktop' | 'mobile';

export interface FeelBudget {
  /** p95 of per-interaction latency (Event Timing, INP-style). */
  readonly p95LatencyMs: number;
  /** The first interaction pays for lazy work; Tim felt it on the first keystroke. */
  readonly firstLatencyMs: number;
  /** Layout shift during the flow, including shifts CLS ignores after input. */
  readonly shift: number;
  /** A watched element jumping back and forth within four frames. */
  readonly flickers: number;
  readonly droppedFrames: number;
  readonly maxBlockingMs: number;
}

export interface FeelScenario {
  readonly id: string;
  readonly label: string;
  readonly route: string;
  readonly auth: boolean;
  readonly platforms: readonly FeelPlatform[];
  /** Elements that must not flicker or jump while the flow runs. */
  readonly watch: readonly string[];
  readonly budget: FeelBudget;
  /** False for scroll-only flows: the browser does not time scrolls as interactions. */
  readonly expectsInput?: boolean;
  /** Paths whose change should run this scenario on a pull request. */
  readonly owners: readonly RegExp[];
  ready(page: Page): Promise<void>;
  run(page: Page, platform: FeelPlatform): Promise<void>;
}

const typing = INTERACTION_CLASS_BUDGETS['type-to-filter-result-update'];
const toggle = INTERACTION_CLASS_BUDGETS['local-ui-toggle'];
const palette = INTERACTION_CLASS_BUDGETS['command-palette-open'];
const routeSwitch = INTERACTION_CLASS_BUDGETS['cached-route-view-switch'];

const TYPING_BUDGET: FeelBudget = {
  p95LatencyMs: typing.firstFeedbackP95Ms,
  firstLatencyMs: toggle.firstFeedbackP95Ms,
  shift: 0.01,
  flickers: 0,
  droppedFrames: 2,
  maxBlockingMs: 50,
};

/** A realistic sentence typed at about 100 wpm, then corrected. */
const COMPOSER_SENTENCE = 'Make my next release easy to find everywhere';
const KEY_DELAY_MS = 40;

const COMPOSER_INPUT = 'Chat Message Input';

async function typeLikeAPerson(page: Page) {
  await page.keyboard.type(COMPOSER_SENTENCE, { delay: KEY_DELAY_MS });
  for (let index = 0; index < 6; index += 1) {
    await page.keyboard.press('Backspace', { delay: KEY_DELAY_MS });
  }
  await page.keyboard.type('anywhere', { delay: KEY_DELAY_MS });
}

async function wheelThrough(page: Page, selector: string, steps: number) {
  const box = await page.locator(selector).first().boundingBox();
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let index = 0; index < steps; index += 1) {
    await page.mouse.wheel(0, 240);
    await page.waitForTimeout(32);
  }
  for (let index = 0; index < steps; index += 1) {
    await page.mouse.wheel(0, -240);
    await page.waitForTimeout(32);
  }
}

const UI_SOURCES =
  /^(apps\/web\/(app|components|hooks|lib\/(ui|hooks|chat))\/|apps\/web\/styles\/|packages\/ui\/)/;

export const FEEL_SCENARIOS: readonly FeelScenario[] = [
  {
    id: 'chat-composer-typing',
    label: 'Type, correct and keep typing in the chat composer',
    route: APP_ROUTES.CHAT,
    auth: true,
    platforms: ['desktop', 'mobile'],
    watch: [
      '[data-testid="chat-composer-surface"]',
      '[data-testid="chat-composer-input-row"]',
    ],
    budget: TYPING_BUDGET,
    owners: [/chat|composer|ChatInput|jovie\//i, UI_SOURCES],
    async ready(page) {
      await page
        .getByRole('textbox', { name: COMPOSER_INPUT })
        .first()
        .waitFor({ state: 'visible' });
    },
    async run(page) {
      await page.getByRole('textbox', { name: COMPOSER_INPUT }).first().click();
      await typeLikeAPerson(page);
    },
  },
  {
    id: 'onboarding-composer-typing',
    label: 'Type the first message on /start',
    route: APP_ROUTES.START,
    auth: false,
    platforms: ['desktop', 'mobile'],
    watch: ['[data-testid="onboarding-chat"]'],
    budget: TYPING_BUDGET,
    owners: [/onboarding|start|chat|composer|ChatInput/i, UI_SOURCES],
    async ready(page) {
      await page
        .getByTestId('onboarding-chat')
        .getByRole('textbox', { name: COMPOSER_INPUT })
        .waitFor({ state: 'visible' });
    },
    async run(page) {
      await page
        .getByTestId('onboarding-chat')
        .getByRole('textbox', { name: COMPOSER_INPUT })
        .click();
      await typeLikeAPerson(page);
    },
  },
  {
    id: 'command-palette',
    label: 'Open the command palette, filter, close it',
    route: APP_ROUTES.CHAT,
    auth: true,
    platforms: ['desktop'],
    watch: ['[data-app-shell-frame="true"]'],
    budget: {
      p95LatencyMs: palette.firstFeedbackP95Ms,
      firstLatencyMs: palette.firstFeedbackP95Ms,
      shift: 0.01,
      flickers: 0,
      droppedFrames: 2,
      maxBlockingMs: 50,
    },
    owners: [/cmdk|CmdK|palette|command/i, UI_SOURCES],
    async ready(page) {
      await page
        .locator('[data-app-shell-frame="true"]')
        .waitFor({ state: 'visible' });
    },
    async run(page) {
      await page.locator('body').click({ position: { x: 4, y: 4 } });
      await page.keyboard.press('ControlOrMeta+k');
      await page.waitForTimeout(150);
      await page.keyboard.type('contacts', { delay: KEY_DELAY_MS });
      await page.keyboard.press('Escape');
    },
  },
  {
    id: 'shell-sidebar-nav',
    label: 'Click through the sidebar',
    route: APP_ROUTES.CHAT,
    auth: true,
    platforms: ['desktop'],
    watch: ['[data-sidebar="sidebar"]', '[data-app-shell-frame="true"]'],
    budget: {
      p95LatencyMs: routeSwitch.firstFeedbackP95Ms,
      firstLatencyMs: routeSwitch.firstFeedbackP95Ms,
      shift: 0.02,
      flickers: 0,
      droppedFrames: 6,
      maxBlockingMs: 100,
    },
    owners: [/sidebar|shell|navigation|Sidebar|layout/i, UI_SOURCES],
    async ready(page) {
      await page
        .locator('a[data-navigation-item-id][href^="/app"]')
        .first()
        .waitFor({ state: 'visible' });
    },
    async run(page) {
      const hrefs = await page
        .locator('a[data-navigation-item-id][href^="/app"]:visible')
        .evaluateAll(nodes =>
          nodes.map(node => node.getAttribute('href') ?? '').filter(Boolean)
        );
      const targets = [...new Set(hrefs)].slice(0, 4);
      for (const href of targets) {
        await page
          .locator(`a[data-navigation-item-id][href="${href}"]:visible`)
          .first()
          .click();
        await page.waitForURL(url => url.pathname === href.split('?')[0], {
          timeout: 20_000,
        });
        await page.waitForTimeout(250);
      }
    },
  },
  {
    id: 'contacts-table-scroll',
    label: 'Scroll the contacts table and open a row',
    route: APP_ROUTES.CONTACTS,
    auth: true,
    platforms: ['desktop'],
    watch: ['[data-testid="contacts-table"]'],
    budget: {
      p95LatencyMs: toggle.firstFeedbackP95Ms,
      firstLatencyMs: toggle.firstFeedbackP95Ms,
      shift: 0.01,
      flickers: 0,
      droppedFrames: 4,
      maxBlockingMs: 50,
    },
    owners: [/contacts|table|Table|people/i, UI_SOURCES],
    async ready(page) {
      // Populated rows, not the loading skeleton.
      await page
        .getByTestId('contacts-table')
        .filter({ visible: true })
        .locator('[data-table-person-cell]')
        .first()
        .waitFor({ state: 'visible' });
    },
    async run(page) {
      await wheelThrough(page, '[data-testid="contacts-table"]', 6);
      await page.waitForTimeout(300);
      // Same target the PR capture opens: the first person's name cell.
      await page
        .getByTestId('contacts-table')
        .filter({ visible: true })
        .locator('[data-table-person-cell] .system-b-table-primary-text')
        .first()
        .click();
      await page.waitForTimeout(300);
    },
  },
  {
    id: 'homepage-scroll',
    label: 'Scroll the homepage top to bottom and back',
    route: '/',
    auth: false,
    expectsInput: false,
    platforms: ['desktop', 'mobile'],
    watch: ['header'],
    budget: {
      p95LatencyMs: toggle.firstFeedbackP95Ms,
      firstLatencyMs: toggle.firstFeedbackP95Ms,
      shift: 0.02,
      flickers: 0,
      droppedFrames: 8,
      maxBlockingMs: 100,
    },
    owners: [
      /app\/\((marketing|home)\)|components\/(marketing|site|homepage)/,
      UI_SOURCES,
    ],
    async ready(page) {
      await page.locator('main').first().waitFor({ state: 'visible' });
    },
    async run(page) {
      await wheelThrough(page, 'main', 12);
    },
  },
];

export function scenariosForChangedFiles(
  changed: readonly string[],
  scenarios: readonly FeelScenario[] = FEEL_SCENARIOS
): FeelScenario[] {
  const feelInfra =
    /^(apps\/web\/(tests\/feel\/|scripts\/feel-|playwright\.config\.feel\.ts)|docs\/performance\/feel\/|\.github\/workflows\/pr-visual-review\.yml)/;
  if (changed.some(path => feelInfra.test(path))) return [...scenarios];
  return scenarios.filter(scenario =>
    changed.some(path => scenario.owners.some(owner => owner.test(path)))
  );
}

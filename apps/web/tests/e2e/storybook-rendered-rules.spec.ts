// @queue-drift-baseline {"baseline":"apps/web/tests/e2e/rendered-rules.baseline.json","semantic":"shrink-only","id":"rendered-rules","check":"pnpm --filter @jovie/web exec playwright test storybook-rendered-rules.spec.ts --config=playwright.config.storybook.ts --workers=2"}
import { expect, type Page, test } from '@playwright/test';
import {
  faultKey,
  faultMessage,
  judgePage,
  newFaults,
  readPage,
} from '../../../../scripts/lib/rendered-rules.mjs';
import { REPLAY } from '../../../../scripts/lib/rendered-rules.replay.mjs';
import baseline from './rendered-rules.baseline.json';

/**
 * Rendered rules (scripts/lib/rendered-rules.mjs) on the parts a customer meets
 * from sign-up to the first day in the app.
 *
 * Recorded faults may only shrink. A screen without a record is measured and
 * printed, not failed; add its line to rendered-rules.baseline.json to hold it.
 */
const SCREENS = {
  'first chat, work step':
    'jovie-components-toolpartsrenderer--library-opportunities-ready',
  'first chat, facts': 'jovie-chatpresenceartifactcard--default',
  'first chat, nothing found':
    'jovie-chatpresenceartifactcard--empty-nothing-verified',
  'chat, open document': 'jovie-joviechat--document-thread',
  'What’s new': 'shell-sidebardockcards--whats-new',
  'sidebar notices': 'shell-sidebardock--all-three',
  sidebar: 'organisms-unifiedsidebar--dashboard',
  'sidebar, setup unfinished':
    'organisms-unifiedsidebar--partial-profile-setup',
  checkout: 'pages-onboarding-checkout-surface--live-profile-with-catalog',
  billing: 'organisms-billingdashboard--default',
  'release panel': 'organisms-releasesidebar-releasesidebar--default',
  'release panel, empty': 'organisms-releasesidebar-releasesidebar--empty',
  tasks: 'features-dashboard-tasks-taskspageclient--eight-tasks',
  'account menu': 'organisms-userbutton--account-menu',
} as const;
const recorded: Record<string, string[]> = baseline;

const faultsOn = async (page: Page) => judgePage(await page.evaluate(readPage));

test.use({ colorScheme: 'dark', contextOptions: { reducedMotion: 'reduce' } });

test.describe('replay of what Tim caught', () => {
  for (const { catches, rule, bad, good } of REPLAY) {
    test(`${rule}: catch ${catches.join(', ')}`, async ({ page }) => {
      await page.setContent(bad);
      const caught = (await faultsOn(page)).map(fault => fault.rule);
      expect(caught, 'what he saw').toContain(rule);
      await page.setContent(good);
      expect(await faultsOn(page), 'the same thing put right').toEqual([]);
    });
  }
});

test.describe('customer screens', () => {
  for (const [name, story] of Object.entries(SCREENS)) {
    test(name, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.addInitScript(() =>
        localStorage.setItem('jovie-theme-storybook', 'dark')
      );
      await page.goto(`/iframe.html?id=${story}&viewMode=story`, {
        waitUntil: 'domcontentloaded',
      });
      const root = page.locator('#storybook-root');
      await expect(
        root,
        `${story} is gone: point "${name}" at the story that replaced it`
      ).not.toBeEmpty({ timeout: 60_000 });
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.move(0, 0);
      const faults = await faultsOn(page);
      const known = recorded[name];
      if (!known) {
        console.log(
          `rendered-rules record ${JSON.stringify({ [name]: faults.map(faultKey) })}`
        );
        if (faults.length) console.log(faultMessage(name, faults));
        return;
      }
      const added = newFaults(faults, known);
      expect(added, faultMessage(name, added)).toEqual([]);
    });
  }
});

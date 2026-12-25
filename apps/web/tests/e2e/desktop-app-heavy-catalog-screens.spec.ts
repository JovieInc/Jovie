/**
 * Every main screen for a made-up artist with a big, old catalog (JOV-17993).
 *
 * `desktop-app-screens.spec.ts` shows a tidy six-release account with an
 * open sidebar. Real accounts carry a decade of releases, dozens of open
 * tasks and a wall of links, and run in the Mac window with the sidebar
 * folded. This captures that state: the `creator-heavy` persona with the
 * heavy-catalog fixture, at the 1470x920 Mac window size, sidebar folded,
 * Mac window runtime on, side panel closed and open.
 *
 * The Mac app cannot run on the Linux build machines, so this is the web app
 * under the desktop runtime at the Mac window size. macOS draws the window
 * buttons outside the page, so a marked stand-in is painted into the
 * titlebar's traffic-light safe area to show what content must clear.
 *
 * The gate is structural: one panel width everywhere and no text or icon
 * closer than 16px to a panel edge. Captures are attached to the run for
 * design review rather than committed as baselines, so this suite adds no
 * snapshot files to the repo's visual-baseline budget.
 */

import { type Browser, expect, type Page, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { installElectronRuntime } from './utils/electron-titlebar-runtime';
import { seedHeavyCatalog } from './utils/heavy-catalog-fixture';
import {
  auditSidePanelEdges,
  SIDE_PANEL_MIN_EDGE_INSET_PX,
} from './utils/side-panel-edge-audit';
import { expectCaptureReady } from './utils/visual-capture-ready';

const PERSONA = 'creator-heavy';
const MAC_WINDOW = { width: 1470, height: 920 } as const;
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3100';

type PanelState = 'closed' | 'open';

/** Every side panel shares one width (SIDEBAR_WIDTH in lib/constants/layout). */
const SIDE_PANEL_WIDTH_PX = 360;

/**
 * Text and icons allowed closer than SIDE_PANEL_MIN_EDGE_INSET_PX to a side
 * panel edge, per screen. Started from the JOV-17993 count (Releases 17,
 * Tasks 15, Home/Work/Profile 0); it only goes down.
 */
const SIDE_PANEL_EDGE_BUDGET: Record<string, number> = {
  home: 0,
  tasks: 0,
  work: 0,
  releases: 0,
  profile: 0,
};

interface HeavyScreen {
  readonly name: string;
  readonly path: string;
  readonly panels: readonly PanelState[];
  readonly openPanel?: (page: Page) => Promise<void>;
  readonly closePanel?: (page: Page) => Promise<void>;
}

// An open rail pushes the route column (it never overlays), so the panel is
// open exactly when the route column stops well short of the window edge.
async function isRightRailOpen(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const route = document.querySelector('#main-content');
    if (!route) return false;
    return window.innerWidth - route.getBoundingClientRect().right > 160;
  });
}

// The rail restores its last state after hydration, so settle before
// deciding whether a toggle is needed, and re-check after each click.
async function setProfileRail(page: Page, open: boolean): Promise<void> {
  await expect(async () => {
    await page.waitForTimeout(750);
    if ((await isRightRailOpen(page)) !== open) {
      await page.getByTestId('artist-profile-rail-toggle').click();
      await page.waitForTimeout(750);
    }
    expect(await isRightRailOpen(page)).toBe(open);
  }).toPass({ timeout: 30_000 });
}

const SCREENS: readonly HeavyScreen[] = [
  {
    name: 'home',
    path: APP_ROUTES.DASHBOARD,
    panels: ['closed', 'open'],
    openPanel: page => setProfileRail(page, true),
    closePanel: page => setProfileRail(page, false),
  },
  {
    name: 'chat',
    path: APP_ROUTES.CHAT,
    // Chat with the panel open is the Profile screen below.
    panels: ['closed'],
    closePanel: page => setProfileRail(page, false),
  },
  {
    name: 'tasks',
    path: APP_ROUTES.TASKS,
    panels: ['closed', 'open'],
    openPanel: async page => {
      const releaseChip = page
        .locator('[data-testid^="task-list-row-"] button[title]')
        .first();
      await releaseChip.click();
      await expect(page.getByTestId('release-sidebar')).toBeVisible({
        timeout: 30_000,
      });
    },
  },
  {
    name: 'work',
    path: `${APP_ROUTES.DASHBOARD}?view=done`,
    panels: ['closed', 'open'],
    openPanel: page => setProfileRail(page, true),
    closePanel: page => setProfileRail(page, false),
  },
  {
    name: 'releases',
    path: `${APP_ROUTES.LIBRARY}?view=releases`,
    panels: ['closed', 'open'],
    openPanel: async page => {
      await page.locator('[data-shell-release-row]').nth(2).click();
      await expect(page.getByTestId('release-sidebar')).toBeVisible({
        timeout: 30_000,
      });
    },
  },
  {
    name: 'audience',
    path: APP_ROUTES.CONTACTS_AUDIENCE,
    panels: ['closed'],
  },
  {
    name: 'profile',
    path: APP_ROUTES.CHAT_PROFILE_PANEL,
    panels: ['open'],
  },
  {
    name: 'settings',
    path: APP_ROUTES.SETTINGS_ACCOUNT,
    panels: ['closed'],
  },
];

async function enterAsHeavyCreator(page: Page): Promise<void> {
  const response = await page.request.get(
    `${BASE_URL}/api/dev/test-auth/enter?persona=${PERSONA}&redirect=/app&session=better-auth`,
    { maxRedirects: 0, timeout: 120_000 }
  );
  expect(response.status()).toBe(303);
}

async function seedOnce(browser: Browser): Promise<void> {
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  await enterAsHeavyCreator(page);
  await seedHeavyCatalog();
  await context.close();
}

async function prepareMacWindowCapture(page: Page): Promise<void> {
  await page.evaluate(() => {
    const safeArea = document.querySelector(
      '[data-testid="electron-traffic-light-safe-area"]'
    );
    const rect = safeArea?.getBoundingClientRect();
    const top = rect && rect.height > 0 ? rect.top + rect.height / 2 - 6 : 14;
    const left = rect && rect.width > 0 ? rect.left + 12 : 14;
    const overlay = document.createElement('div');
    overlay.dataset.testid = 'mac-window-buttons-stand-in';
    overlay.setAttribute('aria-hidden', 'true');
    overlay.style.cssText = `position:fixed;top:${top}px;left:${left}px;display:flex;gap:8px;z-index:2147483647;pointer-events:none`;
    for (const color of ['#ff5f57', '#febc2e', '#28c840']) {
      const dot = document.createElement('span');
      dot.style.cssText = `width:12px;height:12px;border-radius:9999px;background:${color}`;
      overlay.append(dot);
    }
    document.body.append(overlay);
    const devOverlayStyle = document.createElement('style');
    devOverlayStyle.textContent = 'nextjs-portal { display: none !important; }';
    document.head.append(devOverlayStyle);
  });
}

test.use({
  storageState: { cookies: [], origins: [] },
  viewport: MAC_WINDOW,
});

test.describe('Mac window screens with a heavy catalog at 1470x920', () => {
  test.beforeAll(async ({ browser }) => {
    test.setTimeout(240_000);
    await seedOnce(browser);
  });

  for (const screen of SCREENS) {
    for (const panel of screen.panels) {
      test(`${screen.name} with the side panel ${panel}`, async ({
        page,
      }, testInfo) => {
        test.setTimeout(180_000);
        await page
          .context()
          .addCookies([
            { name: 'sidebar:state', value: 'false', url: BASE_URL },
          ]);
        await installElectronRuntime(page);
        await enterAsHeavyCreator(page);
        await page.goto(screen.path, { timeout: 120_000 });
        await page
          .waitForLoadState('networkidle', { timeout: 15_000 })
          .catch(() => undefined);
        expect(new URL(page.url()).pathname).toBe(screen.path.split('?')[0]);

        if (panel === 'open') {
          await screen.openPanel?.(page);
          await expect.poll(() => isRightRailOpen(page)).toBe(true);
          await page
            .waitForLoadState('networkidle', { timeout: 15_000 })
            .catch(() => undefined);
          await expect(
            page.locator('[data-testid="app-shell-right-rail"] .skeleton')
          ).toHaveCount(0, { timeout: 30_000 });
        } else {
          await screen.closePanel?.(page);
          await expect.poll(() => isRightRailOpen(page)).toBe(false);
        }

        await expectCaptureReady(page.locator('body'));
        if (panel === 'open') {
          const audit = await auditSidePanelEdges(page);
          expect(audit, 'an open side panel').not.toBeNull();
          expect(audit?.panelWidth).toBe(SIDE_PANEL_WIDTH_PX);
          expect(
            audit?.violations ?? [],
            `text or icons closer than ${SIDE_PANEL_MIN_EDGE_INSET_PX}px to the panel edge`
          ).toHaveLength(SIDE_PANEL_EDGE_BUDGET[screen.name] ?? 0);
        }
        await prepareMacWindowCapture(page);
        const capturePath = testInfo.outputPath(
          `${screen.name}-panel-${panel}-1470.png`
        );
        await page.screenshot({ path: capturePath, animations: 'disabled' });
        await testInfo.attach(`${screen.name}-panel-${panel}-1470`, {
          path: capturePath,
          contentType: 'image/png',
        });
      });
    }
  }
});

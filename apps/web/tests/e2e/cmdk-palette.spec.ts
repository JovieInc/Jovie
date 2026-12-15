/**
 * E2E: Command palette (Cmd+K).
 *
 * Tests assert the minimal Cmd+K contract — open via Meta+K, search, Enter
 * to navigate, Esc to close. PR #4 (cmd+k unification) is in flight; the
 * future shared palette will preserve this contract, so these assertions
 * continue to pass once #4 lands.
 *
 * Run:
 *   doppler run -- pnpm --filter web exec playwright test cmdk-palette --project=chromium
 *
 * @see apps/web/components/organisms/CommandPalette.tsx
 */

import { expect, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { ensureSignedInUser, hasClerkCredentials } from '../helpers/auth';
import {
  smokeNavigateWithRetry,
  waitForHydration,
} from './utils/smoke-test-utils';

const PALETTE_INPUT = 'input[aria-label="Command Palette Search"]';

test.describe('Command palette — Cmd+K contract', () => {
  test.beforeAll(() => {
    if (!hasClerkCredentials()) {
      test.skip(true, 'Clerk credentials not configured');
    }
  });

  test('Meta+K opens, search + Enter navigates, Esc closes', async ({
    page,
  }) => {
    await ensureSignedInUser(page);
    await smokeNavigateWithRetry(page, APP_ROUTES.RELEASES, {
      timeout: 60_000,
    });
    await waitForHydration(page);

    // Move focus off any auto-focused form element. The palette's global
    // Cmd+K listener bails when the active element is INPUT/TEXTAREA/SELECT
    // (see lib/utils/keyboard.ts isFormElement), so we click the page body
    // before pressing the hotkey.
    await page.locator('body').click({ position: { x: 5, y: 5 } });

    // Open the palette via the global hotkey.
    await page.keyboard.press('Meta+k');
    const paletteInput = page.locator(PALETTE_INPUT);
    await expect(paletteInput).toBeVisible({ timeout: 10_000 });
    await expect(paletteInput).toBeFocused();

    // Type a query that matches the Releases nav item.
    await paletteInput.fill('Releases');

    // Verify at least one cmdk option surfaces. cmdk renders rows with a
    // stable data marker; prefer that to a brittle text selector.
    const matches = page.locator('[data-cmdk-item]');
    await expect(matches.first()).toBeVisible({ timeout: 5_000 });

    // Enter commits the highlighted item — should navigate to releases.
    // Releases live inside Work: /app/releases redirects to the library's
    // releases view (app/app/(shell)/releases/page.tsx).
    await page.keyboard.press('Enter');
    await page.waitForURL(
      url =>
        url.pathname === APP_ROUTES.LIBRARY &&
        url.searchParams.get('view') === 'releases',
      { timeout: 15_000 }
    );

    // Move focus back to the body so the next Meta+K isn't swallowed by an
    // auto-focused form element on the destination route.
    await page.locator('body').click({ position: { x: 5, y: 5 } });

    // Reopen palette to confirm the trigger still works after navigation.
    await page.keyboard.press('Meta+k');
    await expect(page.locator(PALETTE_INPUT)).toBeVisible({ timeout: 10_000 });

    // Escape closes the palette.
    await page.keyboard.press('Escape');
    await expect(page.locator(PALETTE_INPUT)).toBeHidden({ timeout: 5_000 });
  });

  test('sidebar Search opens the palette overlay without blanking the shell', async ({
    page,
  }) => {
    await ensureSignedInUser(page);
    await smokeNavigateWithRetry(page, APP_ROUTES.LIBRARY, {
      timeout: 60_000,
    });
    await waitForHydration(page);

    await expect(page.locator('[data-app-shell-frame="true"]')).toBeVisible();
    await expect(
      page.locator('[data-app-shell-placeholder="true"]')
    ).toHaveCount(0);

    // The sidebar trigger's accessible name is `Search Jovie` (its visible
    // text is `Search`/`Search chats`), see HeaderSearchSurfaceFromContext.
    await page
      .getByRole('button', { name: /Search Jovie$/, exact: true })
      .filter({ visible: true })
      .first()
      .click();

    const paletteInput = page.locator(PALETTE_INPUT);
    await expect(paletteInput).toBeVisible({ timeout: 10_000 });
    await expect(paletteInput).toBeFocused();
    await expect(page.getByTestId('shared-command-palette')).toBeVisible();
    await expect(page.locator('[data-app-shell-frame="true"]')).toBeVisible();
    await expect(
      page.locator('[data-app-shell-placeholder="true"]')
    ).toHaveCount(0);
  });

  test('Meta+K keeps the shell frame visible (no placeholder skeleton)', async ({
    page,
  }) => {
    await ensureSignedInUser(page);
    await smokeNavigateWithRetry(page, APP_ROUTES.LIBRARY, {
      timeout: 60_000,
    });
    await waitForHydration(page);

    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Meta+k');

    await expect(page.locator(PALETTE_INPUT)).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('[data-app-shell-frame="true"]')).toBeVisible();
    await expect(
      page.locator('[data-app-shell-placeholder="true"]')
    ).toHaveCount(0);
    await expect(page.getByTestId('shared-command-palette')).toBeVisible();
  });

  test('keeps command titles readable at 390px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await ensureSignedInUser(page);
    await smokeNavigateWithRetry(page, APP_ROUTES.LIBRARY, {
      timeout: 60_000,
    });
    await waitForHydration(page);
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Control+k');

    const list = page.getByRole('listbox', { name: 'Command Palette Results' });
    for (const name of ['Profile', 'Work', 'Audience']) {
      const title = list.getByText(name, { exact: true }).first();
      await expect(title).toBeVisible();
      await expect
        .poll(() =>
          title.evaluate(element => element.scrollWidth - element.clientWidth)
        )
        .toBeLessThanOrEqual(0);
    }
  });

  test('earns its top gap and keeps the selected row clear of the fade', async ({
    page,
  }) => {
    // The idle live region must not reserve a band between the search divider
    // and the first group: the first heading sits on the same beat as every
    // later group, and keyboard selection always stays inside the list.
    await ensureSignedInUser(page);

    for (const viewport of [
      { width: 390, height: 844 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      await smokeNavigateWithRetry(page, APP_ROUTES.LIBRARY, {
        timeout: 60_000,
      });
      await waitForHydration(page);
      await page.locator('body').click({ position: { x: 5, y: 5 } });
      await page.keyboard.press('Control+k');

      const input = page.locator(PALETTE_INPUT);
      const list = page.getByRole('listbox', {
        name: 'Command Palette Results',
      });
      await expect(input).toBeFocused();

      const geometry = () =>
        page.evaluate(() => {
          const list = document.querySelector(
            '[aria-label="Command Palette Results"]'
          ) as HTMLElement;
          const status = list.previousElementSibling as HTMLElement;
          // The search field's own divider, above the results column.
          const divider =
            status.parentElement?.firstElementChild?.getBoundingClientRect()
              .bottom ?? list.getBoundingClientRect().top;
          const sections = [
            ...list.querySelectorAll('[data-palette-section]'),
          ] as HTMLElement[];
          const heading = (section: HTMLElement) =>
            section.firstElementChild as HTMLElement;
          const rows = [...list.querySelectorAll('[data-cmdk-item]')];
          return {
            statusIdle: status.getAttribute('data-idle'),
            statusHeight: status.getBoundingClientRect().height,
            // Every group sits one 4px beat below a rule: the first below the
            // search divider, the rest below their own section hairline.
            firstGap:
              heading(sections[0]).getBoundingClientRect().top - divider,
            groupGap:
              sections[1] === undefined
                ? null
                : heading(sections[1]).getBoundingClientRect().top -
                  (sections[1].getBoundingClientRect().top + 1),
            fadeBottom: list.getAttribute('data-fade-bottom'),
            scrollTop: list.scrollTop,
            overflow: list.scrollHeight - list.clientHeight,
            rows: rows.length,
          };
        });

      // The loading announcement is transient; the defect is the band that
      // stays behind once results settle, so measure the settled palette.
      await expect(list.getByRole('option').first()).toBeVisible();
      await expect
        .poll(async () => (await geometry()).statusHeight, { timeout: 15_000 })
        .toBeLessThanOrEqual(1);

      const idle = await geometry();
      expect(idle.statusIdle, 'idle live region must not reserve height').toBe(
        'true'
      );
      expect(idle.statusHeight, 'idle live region height').toBeLessThanOrEqual(
        1
      );
      expect(idle.groupGap).not.toBeNull();
      expect(
        Math.abs(idle.firstGap - (idle.groupGap as number)),
        `first group sits ${idle.firstGap}px below the search rule, later groups ${idle.groupGap}px below theirs`
      ).toBeLessThanOrEqual(1);

      if (idle.overflow > 0) {
        expect(idle.fadeBottom, 'clipped rows must show the edge fade').toBe(
          'true'
        );
      }

      for (let i = 0; i < idle.rows - 1; i++)
        await page.keyboard.press('ArrowDown');

      const settled = await geometry();
      if (idle.overflow > 0) {
        expect(
          settled.scrollTop,
          'selection must scroll the list'
        ).toBeGreaterThan(0);
        expect(
          settled.fadeBottom,
          'nothing is clipped once the last row is selected'
        ).toBeNull();
      }

      const active = await input.getAttribute('aria-activedescendant');
      const activeBox = await page.evaluate(id => {
        const row = document.getElementById(id as string) as HTMLElement;
        const list = document.querySelector(
          '[aria-label="Command Palette Results"]'
        ) as HTMLElement;
        const view = list.getBoundingClientRect();
        const box = row.getBoundingClientRect();
        return { above: view.top - box.top, below: box.bottom - view.bottom };
      }, active);
      expect(activeBox.above).toBeLessThanOrEqual(0);
      expect(activeBox.below).toBeLessThanOrEqual(0);

      await page.keyboard.press('Escape');
    }
  });
});

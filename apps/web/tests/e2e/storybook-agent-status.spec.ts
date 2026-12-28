import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { wcag22AaAxeOptions } from '@/lib/a11y-gates/wcag-standard.cjs';

const EVIDENCE = join('test-results', 'agent-status-evidence');
const MATRIX = 'ui-atoms-statusglyph--operation-states';
const CHAT = 'jovie-components-toolpartsrenderer--receipt-lifecycle';

async function open(page: Page, story: string) {
  await page.goto(`/iframe.html?id=${story}&viewMode=story`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(
    page.locator(
      story === CHAT
        ? '#storybook-root .system-b-chat-working-line'
        : '#storybook-root [data-status-glyph]'
    )
  ).not.toHaveCount(0, { timeout: 180_000 });
}

for (const theme of ['dark', 'light'] as const) {
  for (const width of [390, 1280, 1440]) {
    test(`operation states and stable chat completion ${theme} ${width}`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.addInitScript(
        value => localStorage.setItem('jovie-theme-storybook', value),
        theme
      );
      await open(page, MATRIX);
      const glyphs = page.locator('#storybook-root [data-status-glyph]');
      await expect(glyphs).toHaveCount(7);
      await expect(
        page.locator('#storybook-root [data-fill="check"]')
      ).toHaveCount(1);
      await expect(page.locator('html')).toHaveClass(
        new RegExp(`\\b${theme}\\b`)
      );
      const audit = await new AxeBuilder({ page })
        .include('#storybook-root')
        .options(wcag22AaAxeOptions())
        .analyze();
      expect(audit.violations).toEqual([]);
      await mkdir(EVIDENCE, { recursive: true });
      const matrixCapture = await page.screenshot({ animations: 'disabled' });
      await writeFile(
        join(EVIDENCE, `states-${theme}-${width}.png`),
        matrixCapture
      );
      await info.attach('seven-operation-states.png', {
        body: matrixCapture,
        contentType: 'image/png',
      });
      await open(page, CHAT);
      const row = page.locator('.system-b-chat-working-line');
      const status = row.getByRole('status');
      const sentinel = page.getByTestId('status-layout-sentinel');
      const before = {
        row: await row.boundingBox(),
        sentinel: await sentinel.boundingBox(),
      };
      const owner = await status.elementHandle();
      await expect(status).toHaveAttribute('aria-live', 'polite');
      await expect(status).toHaveText('Inspecting that source');
      await expect(row.locator('[data-jo-state="thinking"]')).toHaveAttribute(
        'height',
        '16'
      );
      expect(
        await row.evaluate(el => el.getAnimations({ subtree: true }).length)
      ).toBe(0);
      // Exercise the diagnostic states intentionally. Normal chat hides these receipts.
      await page.evaluate(() =>
        localStorage.setItem('jovie:chat-verbose', '1')
      );
      for (const [event, expected] of [
        ['unconfirmed', 'pending'],
        ['Interrupt', 'unknown'],
        ['succeeded', 'succeeded'],
        ['failed', 'failed'],
        ['cancelled', 'cancelled'],
        ['pending', 'pending'],
        ['working', 'working'],
      ] as const) {
        const button = page.getByRole('button', { name: event, exact: true });
        await button.focus();
        await button.press('Enter');
        await expect(button).toBeFocused();
        await expect(status).toHaveAttribute('data-operation-status', expected);
        await expect(row.getByRole('img')).toHaveCount(0);
        expect(
          await status.evaluate(
            (element, previous) => element === previous,
            owner
          )
        ).toBe(true);
        await expect(status).not.toHaveText(/\d+s$/);
        expect(await row.boundingBox()).toEqual(before.row);
        const disclosure = row.getByRole('button');
        if (['failed', 'cancelled', 'pending'].includes(event)) {
          await expect(disclosure).toHaveAttribute('aria-expanded', 'true');
          await disclosure.press('Enter');
          await expect(disclosure).toHaveAttribute('aria-expanded', 'false');
        }
        expect(await sentinel.boundingBox()).toEqual(before.sentinel);
      }
      // Status text must not introduce horizontal overflow on compact screens.
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth
        )
      ).toBe(true);
      await page
        .getByRole('button', { name: 'succeeded', exact: true })
        .click();
      await expect(page.getByRole('status')).toHaveCount(1);
      await expect(page.getByRole('alert')).toHaveCount(0);
      const capture = await page.screenshot({ animations: 'disabled' });
      await writeFile(join(EVIDENCE, `chat-${theme}-${width}.png`), capture);
      await info.attach('persisted-success.png', {
        body: capture,
        contentType: 'image/png',
      });
    });
  }
}

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`working ring obeys visibility and motion preference ${reducedMotion}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion });
    await open(page, MATRIX);
    // The catalog freezes every animation for deterministic snapshots. Remove only
    // that test fixture to measure the production CSS under the real media query.
    await page
      .locator('style[data-jovie-storybook-fixtures]')
      .evaluateAll(styles => styles.forEach(style => style.remove()));
    const working = page.locator(
      '#storybook-root [data-status-glyph="working"] svg'
    );
    await expect(working).toHaveClass(/motion-safe:animate-spin/);
    await expect
      .poll(() =>
        working.evaluate(element => getComputedStyle(element).animationName)
      )
      .toBe(reducedMotion === 'reduce' ? 'none' : 'spin');
    const statusOwner = page.locator(
      '#storybook-root [data-status-glyph="working"]'
    );
    const box = await statusOwner.boundingBox();
    await page.locator('#storybook-root').evaluate(element => {
      element.style.marginTop = '200vh';
    });
    await expect(working).not.toHaveClass(/motion-safe:animate-spin/);
    await page.locator('#storybook-root').evaluate(element => {
      element.style.marginTop = '';
    });
    await expect(working).toHaveClass(/motion-safe:animate-spin/);
    expect(await statusOwner.boundingBox()).toEqual(box);
    for (const state of [
      'idle',
      'pending',
      'succeeded',
      'failed',
      'cancelled',
      'unknown',
    ]) {
      expect(
        await page
          .locator(`[data-status-glyph="${state}"] svg`)
          .evaluate(element => getComputedStyle(element).animationName)
      ).toBe('none');
    }
  });
}

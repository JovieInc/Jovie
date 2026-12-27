import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { expect, type Page } from '@playwright/test';
import { installPublicRouteMocks } from './public-surface-helpers';
import {
  settleViewport,
  type ViewportSweepViolation,
} from './viewport-sweep-audit';
import { SWEEP_HEIGHT } from './viewport-sweep-plan';

/** Shared harness for tests/e2e/profile/viewport-sweep.spec.ts. */
const SHOT_DIR = path.resolve('test-results/viewport-sweep-shots');

export async function shot(
  page: Page,
  width: number,
  state: string,
  fullPage = false
) {
  await mkdir(SHOT_DIR, { recursive: true });
  await page.screenshot({
    path: path.join(SHOT_DIR, `${width}-${state}.png`),
    fullPage,
  });
}

export type SweepFinding = Pick<ViewportSweepViolation, 'detail'> & {
  readonly code: string;
};

export function format(label: string, violations: readonly SweepFinding[]) {
  return violations.length === 0
    ? ''
    : `${label}\n${violations.map(v => `  [${v.code}] ${v.detail}`).join('\n')}`;
}

/** Collect every failure of a test, then fail once with all of them. */
export function createCollector() {
  const failures: string[] = [];
  return {
    add(label: string, violations: readonly SweepFinding[]) {
      const text = format(label, violations);
      if (text) failures.push(text);
    },
    addText(text: string) {
      failures.push(text);
    },
    assertClean() {
      expect(failures, failures.join('\n\n')).toEqual([]);
    },
  };
}

export async function openProfile(page: Page, url: string, width: number) {
  await installPublicRouteMocks(page);
  await page.setViewportSize({ width, height: SWEEP_HEIGHT });
  const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
  expect(response?.status()).toBe(200);
  await expect(page.getByTestId('public-profile-layout-shell')).toBeVisible();
  await expect(
    page
      .locator(
        '[data-testid="profile-compact-shell"][data-interactive-ready="true"], [data-testid="profile-desktop-surface"][data-interactive-ready="true"]'
      )
      .first()
  ).toBeVisible();
  await settleViewport(page);
}

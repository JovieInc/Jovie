import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import {
  type Branch,
  diffFlow,
  type Frame,
} from '../../../scripts/flow-storyboard.mts';

const dir =
  process.env.GOLDEN_PATH_PREVIEW_CERTIFICATION === '1' &&
  process.env.GOLDEN_PATH_CHECKOUT_TRACK === 'paid' &&
  process.env.RUNNER_TEMP &&
  join(process.env.RUNNER_TEMP, 'signup-storyboard');
const frames: Frame[] = [];

export function detectScreen() {
  const landmarks = {
    home: '[data-testid="homepage-primary-cta"]',
    claim: '[data-testid="onboarding-confirm-handle"]',
    preview: '[data-testid="onboarding-music-step"][data-music-state="ready"]',
    who: '[data-testid="onboarding-who-step"] input[data-onboarding-who-input]',
    code: '[data-auth-email-code-step="code"]',
    auth: '[data-auth-shell-hydrated="true"]',
    offer: '[data-testid="onboarding-checkout-skip"]',
    live: '[data-live-state="live"]',
    releases:
      '[data-testid^="release-open-"], [data-shell-release-row][data-release-id]',
    composer: '[aria-label="Chat message input" i]',
    listen: 'a[href^="https://open.spotify.com/"]',
    upgrade: '[data-testid="tasks-upgrade-interstitial"]',
    success: '[data-testid="checkout-success-status"]',
    workspace: '[data-testid="tasks-workspace"]',
  };

  for (const [name, selector] of Object.entries(landmarks)) {
    for (const element of document.querySelectorAll(selector)) {
      if (!element.checkVisibility({ visibilityProperty: true })) continue;
      // SignUpOauthErrorBanner sits above the hydrated AuthShell.
      if (
        name === 'auth' &&
        element.getAttribute('data-auth-shell-mode') === 'sign-up'
      ) {
        for (const alert of document.querySelectorAll('[role="alert"]')) {
          if (
            alert.checkVisibility({ visibilityProperty: true }) &&
            alert.textContent?.trim() ===
              'Something went wrong with sign-up. Please try again.'
          )
            return 'recovery';
        }
      }
      return name;
    }
  }
  return 'unknown';
}

async function snapshot(page: Page, id: string, releasePath?: string) {
  if (!dir) return;
  const url = new URL(page.url());
  if (url.origin !== process.env.BASE_URL) return;
  const screen = await page.evaluate(detectScreen);
  const route =
    url.pathname === releasePath ? '/:artist/:release' : url.pathname;
  const bytes = await page.screenshot({
    timeout: 3000,
    mask: [
      page.locator(
        'input:not([type="radio"], [type="checkbox"]), iframe, [autocomplete="one-time-code"]'
      ),
      page.getByText(/\S+@\S+\.\S+/),
    ],
  });
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(join(dir, `${frames.length}.png`), bytes, { mode: 0o600 });
  frames.push({ id, route, screen });
}

export async function captureBranch(
  page: Page,
  id: Branch,
  releasePath?: string
) {
  if (!dir) return;
  const viewport = page.viewportSize();
  if (!viewport) return;
  try {
    if (id === 'provider-error') {
      await page
        .locator(
          '[data-auth-shell-mode="sign-up"][data-auth-shell-hydrated="true"]'
        )
        .waitFor({ state: 'visible', timeout: 5000 });
    }
    await snapshot(page, id, releasePath);
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.evaluate(
        () =>
          new Promise<void>(resolve =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      await snapshot(page, `${id}-mobile`, releasePath);
    } finally {
      await page.setViewportSize(viewport);
    }
  } catch {
    console.warn(`Storyboard capture incomplete: ${id}`);
  }
}

export async function captureFreeReturn(page: Page) {
  if (!dir) return;
  const tab = await page
    .context()
    .newPage()
    .catch(() => null);
  if (!tab) return;
  try {
    await tab.goto('/app/tasks', {
      waitUntil: 'domcontentloaded',
      timeout: 10000,
    });
    await tab
      .locator(
        '[data-testid="tasks-upgrade-interstitial"], [data-testid="tasks-workspace"]'
      )
      .first()
      .waitFor({ timeout: 5000 });
    await captureBranch(tab, 'returning-free');
  } catch {
    console.warn('Storyboard free return unavailable');
  } finally {
    await tab.close().catch(() => undefined);
  }
}

export function finishStoryboard() {
  if (!dir) return;
  try {
    const findings = diffFlow(frames);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    writeFileSync(
      join(dir, 'report.json'),
      JSON.stringify({
        sha: process.env.EXPECTED_COMMIT_SHA,
        frames,
        findings,
      }),
      { mode: 0o600 }
    );
    for (const finding of findings) {
      if (!finding.known)
        console.warn(`::warning::Storyboard ${finding.kind}: ${finding.id}`);
    }
  } catch {
    console.warn('Storyboard report unavailable');
  }
}

import { writeFile } from 'node:fs/promises';
import { expect, type Page, type TestInfo } from '@playwright/test';
import { expectedPublicProfileLayout } from './profile-desktop-surface';

/** The JOV-6571 four-mode contract, exercised through the real profile controls.
 *  Layout-aware (JOV-11623): at desktop widths the canonical desktop surface
 *  (Pen frame D9kdx) owns the presentation — the same URL/data-mode/aria-current
 *  contract is asserted through its pill navigation instead of the bottom nav.
 *
 *  JOV-14241: Events is a destination only when the profile has upcoming
 *  events. The caller states which case its profile is in, because reading it
 *  off the page would let a missing Events tab certify itself. When Events is
 *  hidden, `mode=tour` must land on Home with no Events control, and the
 *  deep-link/refresh/history sequence runs from Music instead.
 */
export type ProfileEventsDestination = 'offered' | 'hidden';

export async function certifyProfileModeHistory(
  page: Page,
  testInfo: TestInfo,
  handle: string,
  { events = 'offered' }: { events?: ProfileEventsDestination } = {}
) {
  const [entryMode, entryLabel] =
    events === 'offered' ? ['tour', 'Events'] : ['listen', 'Music'];
  const source = 'jov-6572';
  const href = (mode: string) =>
    `/${handle}?${mode === 'profile' ? '' : `mode=${mode}&`}source=${source}`;
  const desktop =
    expectedPublicProfileLayout(page.viewportSize()?.width ?? 0) === 'desktop';
  const musicOpensFolded = !desktop && entryMode === 'listen';
  const surface = page.getByTestId(
    desktop ? 'profile-desktop-surface' : 'profile-compact-surface'
  );
  const nav = desktop
    ? surface.getByRole('navigation', { name: 'Profile Navigation' })
    : page.getByTestId('profile-bottom-nav');
  const bar = surface.locator('.profile-tab-strip__nav');
  const navFrame = musicOpensFolded ? bar : nav;
  const expectMusicDock = async () => {
    await expect(surface).toHaveAttribute('data-dock', 'true');
    const width = page.viewportSize()?.width ?? 0;
    const banner = page.getByTestId('profile-shell-banner');
    let dockY = 0;
    if (handle === 'unfazed') {
      await expect(banner).toBeInViewport({ ratio: 1 });
      await expect(banner.getByTestId('claim-banner-copy')).toBeVisible();
      await expect(banner.getByTestId('claim-banner-cta')).toBeVisible();
      const box = await banner.boundingBox();
      if (!box) throw new Error('Missing unclaimed profile banner');
      expect(box.y).toBe(0);
      expect(box.height).toBeGreaterThan(0);
      dockY = box.y + box.height;
    } else if (handle === 'tim') {
      await expect(banner).toBeHidden();
    } else {
      throw new Error(`Missing Music dock banner expectation for ${handle}`);
    }
    await expect
      .poll(() => bar.boundingBox(), { message: 'Music tabs must dock on top' })
      .toEqual({ x: 0, y: dockY, width, height: 56 });
    await expect(bar).toBeInViewport({ ratio: 1 });
    const artist = surface.getByTestId('profile-compact-artist');
    await expect(artist).toHaveCSS('opacity', '1');
    await expect(artist).toBeInViewport({ ratio: 1 });
    let edge = await artist.evaluate(el => el.getBoundingClientRect().right);
    const labels = [
      'Home',
      'Music',
      ...(events === 'offered' ? ['Events'] : []),
      'About',
      'Menu',
    ];
    for (const name of labels) {
      const button = bar.getByRole('button', { name, exact: true });
      await expect(button).toBeInViewport({ ratio: 1 });
      await button.click({ trial: true, timeout: 5_000 });
      const hit = await button.boundingBox();
      if (!hit) throw new Error(`${name} has no visible hit target`);
      expect(hit, name).toMatchObject({ y: dockY + 4, height: 48 });
      expect(hit.width, name).toBeGreaterThanOrEqual(44);
      expect(hit.x, name).toBeGreaterThanOrEqual(edge);
      edge = hit.x + hit.width;
      expect(edge, name).toBeLessThanOrEqual(width);
    }
  };
  // Wide destinations have hrefs, including the keyboard and modified-click
  // behavior of links. Compact mode controls are buttons in the dock.
  const destination = (label: string) =>
    nav.getByRole(desktop ? 'link' : 'button', { name: label, exact: true });
  const ready = async () => {
    await expect(
      page.getByTestId(
        desktop ? 'profile-desktop-surface' : 'profile-compact-shell'
      )
    ).toHaveAttribute('data-interactive-ready', 'true');
  };
  const observations: unknown[] = [];
  let stage = `direct-${entryMode}`;
  const capture = async (name: string) => {
    const path = testInfo.outputPath(name);
    await page.screenshot({ path, animations: 'disabled', timeout: 10_000 });
    await testInfo.attach(name, { path, contentType: 'image/png' });
  };
  const observe = async (name: string) => {
    observations.push({
      stage: name,
      observedAt: new Date().toISOString(),
      ...(await page.evaluate(
        shellId => ({
          url: location.href,
          mode:
            document
              .querySelector(`[data-testid="${shellId}"]`)
              ?.getAttribute('data-mode') ?? null,
          selected:
            document.querySelector(
              '[data-testid="profile-bottom-nav"] [aria-current="page"], [data-testid="profile-desktop-surface"] [data-public-profile-nav] [aria-current="page"]'
            )?.textContent ?? null,
          historyLength: history.length,
          // Guard-level receipts from lib/testing/runtime-trace: which
          // history-effect guard fired/blocked, in order (B/C diagnostics).
          runtimeTrace:
            (window as unknown as { __JOVIE_RUNTIME_TRACE__?: unknown })
              .__JOVIE_RUNTIME_TRACE__ ?? null,
        }),
        desktop ? 'profile-desktop-surface' : 'profile-compact-surface'
      )),
    });
    await writeFile(
      testInfo.outputPath('profile-mode-history.json'),
      JSON.stringify(
        {
          candidateId: process.env.CANONICAL_CANDIDATE_ID,
          runId: process.env.CANONICAL_RUN_ID,
          stage,
          viewport: page.viewportSize(),
          observations,
        },
        null,
        2
      )
    );
  };
  const aligned = async (mode: string, label: string) => {
    await expect(page).toHaveURL(
      url => `${url.pathname}${url.search}` === href(mode),
      { timeout: 15_000 }
    );
    await expect(surface).toHaveAttribute('data-mode', mode);
    await expect(destination(label)).toHaveAttribute('aria-current', 'page');
    if (!desktop && mode === 'listen') await expectMusicDock();
    await observe(stage);
  };
  try {
    if (events === 'hidden') {
      stage = 'direct-tour-hidden';
      expect(
        (
          await page.goto(href('tour'), { waitUntil: 'domcontentloaded' })
        )?.status()
      ).toBe(200);
      await ready();
      await aligned('profile', 'Home');
      await expect(destination('Events')).toHaveCount(0);
      await capture('direct-tour-hidden.png');
      stage = `direct-${entryMode}`;
    }
    expect(
      (
        await page.goto(href(entryMode), { waitUntil: 'domcontentloaded' })
      )?.status()
    ).toBe(200);
    await ready();
    await aligned(entryMode, entryLabel);
    const navBox = await navFrame.boundingBox();
    await capture(`direct-${entryMode}.png`);
    stage = 'home';
    await destination('Home').click({
      noWaitAfter: true,
      timeout: 10_000,
    });
    await aligned('profile', 'Home');
    // A bounded stability observation is intentional: a transient match cannot
    // certify the recorded delayed URL/refresh regression.
    await page.waitForTimeout(15_000);
    stage = 'home-after-15s';
    await aligned('profile', 'Home');
    const homeNavBox = await navFrame.boundingBox();
    expect(navBox).not.toBeNull();
    expect(homeNavBox).not.toBeNull();
    if (musicOpensFolded) {
      // A phone Music link opens with the header folded, so the tabs are docked
      // across the top. Home returns them to their resting place in the page.
      const width = page.viewportSize()?.width;
      const boxes = JSON.stringify({ navBox, homeNavBox });
      expect(homeNavBox?.y, `Home must undock: ${boxes}`).toBeGreaterThan(
        navBox?.height ?? Number.POSITIVE_INFINITY
      );
      expect(homeNavBox?.width).toBeLessThan(width ?? 0);
      await expect(bar).toBeInViewport({ ratio: 1 });
      await expect(nav).toBeInViewport({ ratio: 1 });
    } else {
      for (const key of ['x', 'y', 'width', 'height'] as const) {
        expect(
          Math.abs(homeNavBox![key] - navBox![key]),
          `nav ${key} must hold across the mode switch: ${JSON.stringify({
            key,
            navBox,
            homeNavBox,
          })}`
        ).toBeLessThanOrEqual(1);
      }
    }
    await capture('home-after-15s.png');
    stage = 'home-reloaded';
    expect(
      (await page.reload({ waitUntil: 'domcontentloaded' }))?.status()
    ).toBe(200);
    await ready();
    await aligned('profile', 'Home');
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
    await capture('home-reloaded.png');
    const historyLength = await page.evaluate(() => history.length);
    stage = `back-${entryMode}`;
    await page.goBack({ waitUntil: 'domcontentloaded', timeout: 15_000 });
    await aligned(entryMode, entryLabel);
    stage = 'forward-home';
    await page.goForward({ waitUntil: 'domcontentloaded', timeout: 15_000 });
    await aligned('profile', 'Home');
    expect(await page.evaluate(() => history.length)).toBe(historyLength);
    const nearby: [string, string][] = [
      ['listen', 'Music'],
      ['about', 'About'],
      ...(events === 'offered' ? [['tour', 'Events'] as [string, string]] : []),
      ['profile', 'Home'],
    ];
    for (const [mode, label] of nearby) {
      stage = `nearby-${mode}`;
      const control = destination(label);
      await control.focus();
      await control.press('Enter');
      await aligned(mode, label);
      await expect(control).toBeFocused();
    }
    if (musicOpensFolded) {
      stage = 'home-to-music';
      await destination('Music').click();
      await aligned('listen', 'Music');
      stage = 'music-reloaded';
      expect(
        (await page.reload({ waitUntil: 'domcontentloaded' }))?.status()
      ).toBe(200);
      await ready();
      await aligned('listen', 'Music');
      await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
      await capture('music-reloaded.png');
    }
  } finally {
    if (!page.isClosed()) await observe('last-observed');
    const path = testInfo.outputPath('profile-mode-history.json');
    await writeFile(
      path,
      JSON.stringify(
        {
          candidateId: process.env.CANONICAL_CANDIDATE_ID,
          runId: process.env.CANONICAL_RUN_ID,
          stage,
          viewport: page.viewportSize(),
          observations,
        },
        null,
        2
      )
    );
    await testInfo.attach('profile-mode-history.json', {
      path,
      contentType: 'application/json',
    });
    if (!page.isClosed()) await capture('last-navigation-state.png');
  }
}

import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { expect, test } from '@playwright/test';
import {
  APP_FLAG_OVERRIDES_COOKIE,
  FF_OVERRIDES_KEY,
} from '@/lib/flags/overrides';
import {
  CAPTURE_UNTIL_SELECTORS,
  CLEAR_FOCUS_SCENARIO_IDS,
} from '@/lib/screenshots/artist-profiles-page-scenarios';
import {
  type CaptureBox,
  findCutContent,
  isInsideCapture,
  MUST_SHOW_SELECTORS,
  readPaintedBoxes,
  type ScreenshotImageSize,
} from '@/lib/screenshots/capture-content';
import { CAPTURE_PADDING } from '@/lib/screenshots/dashboard-scenarios';
import { parseWhatsNewFeed, WHATS_NEW_PATH } from '@/lib/whats-new';
import {
  getScreenshotScenario,
  SCREENSHOT_MOBILE_SAFE_AREA,
  SCREENSHOT_SCENARIOS,
  SCREENSHOT_VIEWPORTS,
} from '../../lib/screenshots/registry';
import {
  isScreenshotManifestEntry,
  type ScreenshotManifestEntry,
} from '../../lib/screenshots/types';
import { formatScreenshotCatalogManifest } from '../../scripts/format-screenshot-catalog-manifest';
import { pruneFixedOwnedOutputFiles } from '../../scripts/owned-output-path';
import { optimizePngLosslessly, pngSize } from '../../scripts/png-optimization';
import { syncScreenshotPublicExport } from '../../scripts/sync-screenshot-public-export';
import { replaceWithAtomicSibling } from './atomic-output';
import {
  assertImagesReadyForCapture,
  assertNoDevOverlays,
  CATALOG_OUTPUT_DIR,
  captureLocator,
  hideTransientUI,
  PUBLIC_EXPORT_DIR,
  prepareImagesForScreenshot,
  resolveScreenshotClock,
  TIMEOUTS,
  waitForSettle,
} from './helpers';
import { captureOnlyWhenImagesReady } from './image-prep-policy';
import {
  readScreenshotRunSource,
  resolveScreenshotEvidence,
} from './source-provenance';

const SCREENSHOT_FLAG_OVERRIDES = JSON.stringify({});

type CatalogManifestEntry = ScreenshotManifestEntry & ScreenshotImageSize;

const MANIFEST_PATH = join(CATALOG_OUTPUT_DIR, 'manifest.json');

async function readOptionalFile(path: string): Promise<Buffer | null> {
  try {
    return await readFile(path);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

async function readManifestEntries() {
  const existingManifest = await readFile(MANIFEST_PATH, 'utf8').catch(
    error => {
      if (
        error instanceof Error &&
        'code' in error &&
        error.code === 'ENOENT'
      ) {
        return null;
      }
      throw error;
    }
  );

  if (!existingManifest) {
    return new Map<string, CatalogManifestEntry>();
  }

  try {
    const parsed = JSON.parse(existingManifest);
    if (!Array.isArray(parsed)) {
      return new Map<string, CatalogManifestEntry>();
    }

    return new Map(
      parsed
        .filter((entry): entry is CatalogManifestEntry =>
          isScreenshotManifestEntry(entry)
        )
        .map(entry => [entry.id, entry] as const)
    );
  } catch {
    return new Map<string, CatalogManifestEntry>();
  }
}

function sameValueArray(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function hasSameStableManifestFields(
  previousEntry: CatalogManifestEntry,
  nextEntry: CatalogManifestEntry
) {
  return (
    previousEntry.width === nextEntry.width &&
    previousEntry.height === nextEntry.height &&
    previousEntry.id === nextEntry.id &&
    previousEntry.title === nextEntry.title &&
    previousEntry.group === nextEntry.group &&
    previousEntry.groupLabel === nextEntry.groupLabel &&
    previousEntry.canonicalSurfaceId === nextEntry.canonicalSurfaceId &&
    previousEntry.canonicalSurfaceLabel === nextEntry.canonicalSurfaceLabel &&
    previousEntry.canonicalSurfaceReviewRoute ===
      nextEntry.canonicalSurfaceReviewRoute &&
    previousEntry.route === nextEntry.route &&
    previousEntry.viewport === nextEntry.viewport &&
    previousEntry.theme === nextEntry.theme &&
    sameValueArray(previousEntry.consumers, nextEntry.consumers) &&
    previousEntry.imagePath === nextEntry.imagePath &&
    previousEntry.publicExportPath === nextEntry.publicExportPath
  );
}

async function writeManifest(
  manifestEntriesById: ReadonlyMap<string, CatalogManifestEntry>
) {
  const orderedEntries = SCREENSHOT_SCENARIOS.flatMap(scenario => {
    const entry = manifestEntriesById.get(scenario.id);
    return entry ? [entry] : [];
  });
  const nextManifest = formatScreenshotCatalogManifest(orderedEntries);
  const previousManifest = await readFile(MANIFEST_PATH, 'utf8').catch(
    error => {
      if (
        error instanceof Error &&
        'code' in error &&
        error.code === 'ENOENT'
      ) {
        return null;
      }
      throw error;
    }
  );

  if (previousManifest === nextManifest) {
    return;
  }

  await replaceWithAtomicSibling(MANIFEST_PATH, async temporaryPath => {
    await writeFile(temporaryPath, nextManifest, 'utf8');
    return true;
  });
}

async function resolveCaptureClip(
  page: import('@playwright/test').Page,
  scenario: (typeof SCREENSHOT_SCENARIOS)[number]
): Promise<CaptureBox> {
  const { width, height } = SCREENSHOT_VIEWPORTS[scenario.viewport];
  if (scenario.captureTarget === 'locator' && scenario.captureSelector) {
    const target = page.locator(scenario.captureSelector).first();
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    if (!box) throw new Error(`${scenario.id}: nothing to crop`);
    const untilSelector = CAPTURE_UNTIL_SELECTORS[scenario.id];
    if (untilSelector) {
      const end = await page.locator(untilSelector).first().boundingBox();
      if (!end) throw new Error(`${scenario.id}: nothing to crop`);
      return { ...box, height: end.y + end.height - box.y };
    }
    const padding = CAPTURE_PADDING[scenario.id] ?? 0;
    return {
      x: box.x - padding,
      y: box.y - padding,
      width: box.width + padding * 2,
      height: box.height + padding * 2,
    };
  }
  if (scenario.cropAboveSelector) {
    const box = await page
      .locator(scenario.cropAboveSelector)
      .first()
      .boundingBox();
    if (!box) throw new Error(`${scenario.id}: crop element is not visible`);
    return { x: 0, y: 0, width, height: Math.floor(box.y) };
  }
  return { x: 0, y: 0, width, height };
}

/** A failure keeps this scenario's last committed picture. */
async function assertCaptureContent(
  page: import('@playwright/test').Page,
  scenario: (typeof SCREENSHOT_SCENARIOS)[number],
  clip: CaptureBox
) {
  const cropped =
    scenario.captureTarget === 'locator' || scenario.cropAboveSelector;
  if (cropped && scenario.publicExportPath) {
    expect(
      findCutContent(await page.evaluate(readPaintedBoxes), clip),
      `${scenario.id}: the crop cuts through content`
    ).toEqual([]);
  }
  for (const selector of MUST_SHOW_SELECTORS[scenario.id] ?? []) {
    const box = await page.locator(selector).first().boundingBox();
    expect(
      isInsideCapture(box, clip),
      `${scenario.id}: ${selector} is outside the picture`
    ).toBe(true);
  }
}

async function captureCatalogImage(
  page: import('@playwright/test').Page,
  scenario: (typeof SCREENSHOT_SCENARIOS)[number],
  catalogPath: string,
  clip: CaptureBox
) {
  return replaceWithAtomicSibling(catalogPath, async nextPath => {
    if (scenario.cropAboveSelector || CAPTURE_UNTIL_SELECTORS[scenario.id]) {
      await page.screenshot({ path: nextPath, type: 'png', clip });
    } else if (
      scenario.captureTarget === 'locator' &&
      scenario.captureSelector
    ) {
      await captureLocator(
        page,
        scenario.captureSelector,
        nextPath,
        CAPTURE_PADDING[scenario.id]
      );
    } else {
      await page.screenshot({
        path: nextPath,
        type: 'png',
        fullPage: scenario.fullPage,
      });
    }

    await optimizePngLosslessly(nextPath);

    const previousBuffer = await readOptionalFile(catalogPath);
    const nextBuffer = await readFile(nextPath);
    return previousBuffer === null || !previousBuffer.equals(nextBuffer);
  });
}

async function prepareScenario(
  page: import('@playwright/test').Page,
  id: string
) {
  const scenario = getScreenshotScenario(id);
  if (!scenario) {
    throw new Error(`Unknown screenshot scenario: ${id}`);
  }

  const viewport = SCREENSHOT_VIEWPORTS[scenario.viewport];
  await page.clock.setFixedTime(resolveScreenshotClock(scenario.fixedNow));
  await page.emulateMedia({
    reducedMotion: scenario.reducedMotion ? 'reduce' : 'no-preference',
  });
  await page.setViewportSize(viewport);
  if (scenario.viewport === 'mobile') {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', {
      insets: SCREENSHOT_MOBILE_SAFE_AREA,
    });
  }
  await page.addInitScript(
    ({ cookieName, key, value }) => {
      localStorage.setItem(key, value);
      document.cookie = `${cookieName}=${encodeURIComponent(value)}; path=/; SameSite=Lax`;
    },
    {
      cookieName: APP_FLAG_OVERRIDES_COOKIE,
      key: FF_OVERRIDES_KEY,
      value: SCREENSHOT_FLAG_OVERRIDES,
    }
  );
  const route = new URL(scenario.route, 'http://localhost');
  const captureShellPlayer =
    scenario.group === 'dashboard' &&
    scenario.captureTarget !== 'locator' &&
    scenario.playerTimestamp !== undefined;
  if (captureShellPlayer) {
    route.searchParams.set('capturePlayer', '1');
    route.searchParams.set('playerTimestamp', scenario.playerTimestamp!);
  }
  if (scenario.group === 'dashboard' && scenario.captureTarget !== 'locator') {
    // The capture starts with the current notice already read, just as a
    // returning signed-in creator. No product chrome is painted over/hidden.
    const response = await page.request.get(WHATS_NEW_PATH);
    expect(response.ok()).toBe(true);
    const release = parseWhatsNewFeed(await response.json())?.entries[0];
    if (release) {
      await page.addInitScript(id => {
        localStorage.setItem('jovie.sidebarDock.demo-user-001.seenRelease', id);
      }, release.id);
    }
  }
  await page.goto(`${route.pathname}${route.search}`, {
    waitUntil: 'domcontentloaded',
    timeout: TIMEOUTS.NAVIGATION,
  });

  const isOpenFirstRelease = scenario.interaction === 'open-first-release';
  const initialWaitSelector = isOpenFirstRelease
    ? '[data-testid="releases-matrix"]'
    : scenario.waitFor;
  const initialWait = page.locator(initialWaitSelector).first();
  await expect(initialWait).toBeVisible({ timeout: TIMEOUTS.CONTENT_VISIBLE });

  if (isOpenFirstRelease) {
    await prepareImagesForScreenshot(page);
    await waitForSettle(page, 2000);
    // Only a release that is out has the live links these captures show.
    await page
      .locator('[data-shell-release-row]')
      .filter({ hasNotText: /Scheduled|Draft/ })
      .first()
      .click();
    await expect(page.locator(scenario.waitFor).first()).toBeVisible({
      timeout: TIMEOUTS.SIDEBAR_VISIBLE,
    });
    await expect(
      page.getByTestId('release-live-card').getByText('Spotify', {
        exact: true,
      })
    ).toBeVisible();
  }

  if (scenario.id === 'release-presave-mobile') {
    await expect(
      page.getByRole('heading', { name: 'The Deep End' })
    ).toBeVisible({
      timeout: TIMEOUTS.CONTENT_VISIBLE,
    });
    await expect(page.getByText('Cosmic Gate & Tim White')).toBeVisible();
    await expect(page.getByAltText('The Deep End artwork')).toBeVisible();
    await expect(page.getByText('Listen everywhere')).toBeVisible();
    await expect(page.getByText('Spotify')).toBeVisible();
    await expect(page.getByText('Amazon Music')).toBeVisible();
    await expect(page.getByTestId('smart-link-brand-mark')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'More options' })
    ).toHaveCount(0);
  }

  await prepareImagesForScreenshot(page);
  if (captureShellPlayer) {
    const player = page.getByTestId('audio-surface-expanded-shell');
    await expect(page.getByTestId('shell-audio-dock')).toHaveAttribute(
      'data-state',
      'open'
    );
    await expect(player.getByTestId('desktop-player-track')).toContainText(
      'The Deep End'
    );
    await expect(
      player.getByRole('button', { name: 'Pause (space)', exact: true })
    ).toBeVisible();
    await player
      .getByRole('button', { name: 'Show waveform', exact: true })
      .click();
    await expect(
      player.getByText(scenario.playerTimestamp!, { exact: true })
    ).toBeVisible();
    await expect(page.getByTestId('user-button-loaded')).toBeVisible();
    await expect(page.getByTestId('user-button-loading')).toHaveCount(0);
    await expect(page.getByText('High Priority', { exact: true })).toHaveCount(
      0
    );
    await expect(page.getByText('Jovie Demo', { exact: true })).toHaveCount(0);
    await expect(page.getByText(/@example\.com/)).toHaveCount(0);
    if (scenario.id === 'dashboard-earnings-desktop') {
      await expect(page.getByText('248', { exact: true })).toBeVisible();
      await expect(page.getByText('376', { exact: true })).toBeVisible();
      await expect(page.getByText('624', { exact: true })).toBeVisible();
    }
    await expect(page.locator('[data-sidebar-brand-row]')).toContainText(
      'Tim White'
    );
    const searchLabel = page.locator('[data-app-search-trigger] span').first();
    expect(
      await searchLabel.evaluate(
        element => element.scrollWidth <= element.clientWidth
      )
    ).toBe(true);
    await page.mouse.move(0, 0);
  }
  await waitForSettle(page);
  await hideTransientUI(page);
  if (CLEAR_FOCUS_SCENARIO_IDS.includes(scenario.id)) {
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement)
        document.activeElement.blur();
    });
  }
  await assertNoDevOverlays(page);

  return scenario;
}

let manifestEntriesById = new Map<string, CatalogManifestEntry>();
const gitSha = readScreenshotRunSource();

test.describe('Screenshot Catalog', () => {
  // One worker still runs these in order (playwright.config.screenshots.ts),
  // but a failed scenario must not skip the rest: it keeps its last committed
  // image and manifest entry, is named as a failure, and the others refresh.
  test.describe.configure({ mode: 'default' });

  test.beforeAll(async () => {
    await pruneFixedOwnedOutputFiles(
      dirname(CATALOG_OUTPUT_DIR),
      'current',
      CATALOG_OUTPUT_DIR,
      'SCREENSHOT_CATALOG_OUTPUT_DIR',
      new Set(
        SCREENSHOT_SCENARIOS.map(scenario => `${scenario.id}.png`).concat(
          'manifest.json'
        )
      )
    );
    await pruneFixedOwnedOutputFiles(
      dirname(PUBLIC_EXPORT_DIR),
      'product-screenshots',
      PUBLIC_EXPORT_DIR,
      'PUBLIC_SCREENSHOT_EXPORT_DIR',
      new Set(
        SCREENSHOT_SCENARIOS.flatMap(scenario =>
          scenario.publicExportPath ? [scenario.publicExportPath] : []
        )
      )
    );
    manifestEntriesById = await readManifestEntries();

    for (const id of [...manifestEntriesById.keys()]) {
      if (!SCREENSHOT_SCENARIOS.some(scenario => scenario.id === id)) {
        manifestEntriesById.delete(id);
      }
    }

    await writeManifest(manifestEntriesById);
  });

  for (const scenario of SCREENSHOT_SCENARIOS) {
    test(`captures ${scenario.id}`, async ({ page }) => {
      test.setTimeout(120_000);
      const previousEntry = manifestEntriesById.get(scenario.id) ?? null;
      const preparedScenario = await prepareScenario(page, scenario.id);
      const catalogPath = join(CATALOG_OUTPUT_DIR, `${scenario.id}.png`);
      const imageChanged = await captureOnlyWhenImagesReady(
        () => prepareImagesForScreenshot(page),
        () => assertImagesReadyForCapture(page),
        async () => {
          const clip = await resolveCaptureClip(page, preparedScenario);
          await assertCaptureContent(page, preparedScenario, clip);
          return captureCatalogImage(page, preparedScenario, catalogPath, clip);
        }
      );
      const size = pngSize(await readFile(catalogPath));
      if (!size) throw new Error(`${scenario.id}: capture is not a PNG`);

      if (preparedScenario.publicExportPath) {
        await syncScreenshotPublicExport({
          imagePath: `${preparedScenario.id}.png`,
          publicExportPath: preparedScenario.publicExportPath,
          webRoot: dirname(dirname(CATALOG_OUTPUT_DIR)),
        });
      }

      const evidence = resolveScreenshotEvidence({
        capturedAt: new Date().toISOString(),
        imageChanged,
        previousCapturedAt: previousEntry?.capturedAt,
        previousGitSha: previousEntry?.gitSha,
        sourceGitSha: gitSha,
      });

      const nextManifestEntry: CatalogManifestEntry = {
        id: preparedScenario.id,
        title: preparedScenario.title,
        group: preparedScenario.group,
        groupLabel: preparedScenario.groupLabel,
        canonicalSurfaceId: preparedScenario.canonicalSurfaceId,
        canonicalSurfaceLabel: preparedScenario.canonicalSurfaceLabel,
        canonicalSurfaceReviewRoute:
          preparedScenario.canonicalSurfaceReviewRoute,
        route: preparedScenario.route,
        viewport: preparedScenario.viewport,
        theme: preparedScenario.theme,
        consumers: preparedScenario.consumers,
        capturedAt: evidence.capturedAt,
        gitSha: evidence.gitSha,
        imagePath: `${preparedScenario.id}.png`,
        publicExportPath: preparedScenario.publicExportPath,
        ...size,
      };

      manifestEntriesById.set(
        preparedScenario.id,
        !imageChanged &&
          previousEntry &&
          hasSameStableManifestFields(previousEntry, nextManifestEntry)
          ? previousEntry
          : nextManifestEntry
      );

      await writeManifest(manifestEntriesById);
    });
  }
});

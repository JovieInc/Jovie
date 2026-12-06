/**
 * Interaction feel gate. Drives each scenario in feel-scenarios.ts on a fresh
 * page load (first-keystroke jank only happens once per load), records what a
 * person would feel with feel-probe.ts, and writes one JSON receipt per run.
 * scripts/feel-ratchet.ts turns the receipts into a verdict against
 * docs/performance/feel/baseline.json.
 *
 * Run against a started app (the PR lane serves the exact head on :3100):
 *   BASE_URL=http://127.0.0.1:3100 pnpm --filter @jovie/web feel:measure
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type Browser,
  type BrowserContext,
  expect,
  type Page,
  test,
} from '@playwright/test';
import { installFeelProbe } from './feel-probe';
import {
  FEEL_SCENARIOS,
  type FeelPlatform,
  type FeelScenario,
  scenariosForChangedFiles,
} from './feel-scenarios';

const OUT_DIR = process.env.FEEL_OUTPUT_DIR ?? join('test-results', 'feel');
const RUNS = Number(process.env.FEEL_RUNS ?? 3);
const SELECTED = (process.env.FEEL_SCENARIOS ?? '')
  .split(',')
  .map(id => id.trim())
  .filter(Boolean);
const RECORD_FRAMES = process.env.FEEL_FRAMES !== '0';
const MAX_FRAMES = 16;
const MOBILE_CPU_RATE = 4;

const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
} as const satisfies Record<FeelPlatform, { width: number; height: number }>;

// FEEL_CHANGED_FILES (one path per line) narrows a PR run to the scenarios
// whose owners changed; FEEL_SCENARIOS names ids explicitly.
const CHANGED_FILES = process.env.FEEL_CHANGED_FILES;
const candidates = CHANGED_FILES
  ? scenariosForChangedFiles(
      readFileSync(CHANGED_FILES, 'utf8').split('\n').filter(Boolean)
    )
  : FEEL_SCENARIOS;
const scenarios = SELECTED.length
  ? candidates.filter(scenario => SELECTED.includes(scenario.id))
  : candidates;

async function openScenario(
  browser: Browser,
  scenario: FeelScenario,
  platform: FeelPlatform
) {
  const context = await browser.newContext({
    viewport: VIEWPORTS[platform],
    deviceScaleFactor: platform === 'mobile' ? 2 : 1,
    hasTouch: false,
    reducedMotion: 'no-preference',
  });
  await context.addInitScript(installFeelProbe);
  const page = await context.newPage();
  if (platform === 'mobile') {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: MOBILE_CPU_RATE });
  }
  const target = scenario.auth
    ? `/api/dev/test-auth/enter?persona=creator-ready&redirect=${encodeURIComponent(scenario.route)}`
    : scenario.route;
  await page.goto(target, { waitUntil: 'domcontentloaded' });
  await scenario.ready(page);
  // Let hydration and idle-time prefetches finish so the window measures the
  // interaction, not the load.
  await page.waitForLoadState('load');
  await page.waitForTimeout(800);
  return { context, page };
}

/**
 * Captures PNG frames while the scenario runs, for the frame review. Video
 * containers are refused by the repo's artifact guard, so the review gets a
 * filmstrip instead: one frame before input, frames during, one after.
 */
async function captureFilmstrip(
  page: Page,
  scenario: FeelScenario,
  platform: FeelPlatform
) {
  const prefix = join(OUT_DIR, 'frames', `${scenario.id}.${platform}`);
  mkdirSync(join(OUT_DIR, 'frames'), { recursive: true });
  let frame = 0;
  const shoot = () =>
    page.screenshot({
      path: `${prefix}.frame${String(frame++).padStart(2, '0')}.png`,
      animations: 'allow',
      caret: 'initial',
    });
  await shoot();
  let done = false;
  const running = scenario.run(page, platform).finally(() => {
    done = true;
  });
  while (!done && frame < MAX_FRAMES - 1) {
    await shoot();
  }
  await running;
  await page.waitForTimeout(300);
  await shoot();
}

async function measureOnce(
  browser: Browser,
  scenario: FeelScenario,
  platform: FeelPlatform,
  runIndex: number
) {
  let context: BrowserContext | undefined;
  try {
    const opened = await openScenario(browser, scenario, platform);
    context = opened.context;
    const { page } = opened;
    await page.evaluate(
      ({ label, watch }) => window.__jovieFeel?.begin(label, watch),
      { label: `${scenario.id}.${platform}`, watch: [...scenario.watch] }
    );
    await scenario.run(page, platform);
    await page.waitForTimeout(500);
    const snapshot = await page.evaluate(() => window.__jovieFeel?.end());
    expect(snapshot, 'feel probe must be installed').toBeTruthy();
    return {
      schema: 'jovie.feel-receipt/v1',
      scenarioId: scenario.id,
      platform,
      runIndex,
      url: page.url(),
      snapshot,
    };
  } finally {
    await context?.close();
  }
}

mkdirSync(OUT_DIR, { recursive: true });

for (const scenario of scenarios) {
  for (const platform of scenario.platforms) {
    test(`${scenario.id} (${platform}) feels smooth`, async ({ browser }) => {
      test.setTimeout(60_000 * (RUNS + 1));
      for (let runIndex = 0; runIndex < RUNS; runIndex += 1) {
        const receipt = await measureOnce(
          browser,
          scenario,
          platform,
          runIndex
        );
        writeFileSync(
          join(OUT_DIR, `${scenario.id}.${platform}.run${runIndex}.json`),
          `${JSON.stringify(receipt, null, 2)}\n`
        );
      }
      if (RECORD_FRAMES) {
        // One extra pass for the frame review. It is never scored: taking
        // screenshots costs main-thread time and would skew the timings.
        const { context, page } = await openScenario(
          browser,
          scenario,
          platform
        );
        try {
          await captureFilmstrip(page, scenario, platform);
        } finally {
          await context.close();
        }
      }
    });
  }
}

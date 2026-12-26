import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  storyUrl,
  THEME_STORAGE_KEY,
} from './component-story-evidence-lib.mjs';
import { syntheticBrowser } from './synthetic-browser.cjs';

// Same list as apps/web/lib/a11y-gates/wcag-22-aa.ts (the Storybook gate).
const WCAG_22_AA_TAGS = [
  'wcag2a',
  'wcag2aa',
  'wcag21a',
  'wcag21aa',
  'wcag22aa',
];
// Storybook's own chrome in the preview iframe; never part of a story.
const STORYBOOK_CHROME = [
  '#storybook-docs',
  '.sb-errordisplay',
  '.sb-nopreview',
  '.sb-preparing-story',
  '.sb-preparing-docs',
];
const MAX_ERRORS = 5;

export async function openStoryBrowser(root, options) {
  const webRequire = createRequire(join(root, 'apps/web/package.json'));
  const { chromium } = webRequire('playwright');
  const axeModule = await import(
    pathToFileURL(webRequire.resolve('@axe-core/playwright')).href
  );
  const AxeBuilder =
    axeModule.default?.default ?? axeModule.default ?? axeModule.AxeBuilder;

  const browser = await chromium.launch({ headless: true });
  let closing;
  return {
    close: () => (closing ??= browser.close()),
    warmUp: () => warmUp(browser, options.baseUrl, options.log),
    capture: job => captureOne(browser, job, { ...options, AxeBuilder }),
  };
}

/** Runs in the preview before Storybook boots: record its render outcome. */
function watchStory({ key, theme }) {
  try {
    globalThis.localStorage.setItem(key, theme);
  } catch {}
  const state = { done: false, rendered: false, errors: [], pinnedTheme: null };
  globalThis.__jovieStoryState = state;
  const fail = name => payload => {
    const text = payload?.message ?? payload?.title ?? payload?.description;
    state.errors.push(`${name}${text ? `: ${text}` : ''}`);
    state.done = true;
  };
  const attach = () => {
    const channel = globalThis.__STORYBOOK_ADDONS_CHANNEL__;
    if (!channel) {
      setTimeout(attach, 5);
      return;
    }
    channel.on('storyRendered', () => {
      state.rendered = true;
      state.done = true;
    });
    // Story-level globals (globals: { theme }) force one theme over the seed.
    channel.on('globalsUpdated', payload => {
      const pinned = payload?.storyGlobals ?? {};
      state.pinnedTheme = pinned.themes?.value ?? pinned.theme ?? null;
    });
    channel.on('storyFinished', payload => {
      if (payload?.status === 'error') fail('storyFinished')(payload);
    });
    for (const name of [
      'storyErrored',
      'storyThrewException',
      'playFunctionThrewException',
      'unhandledErrorsWhilePlaying',
      'storyMissing',
    ])
      channel.on(name, fail(name));
  };
  attach();
}

async function waitForStory(page, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  // A Vite dependency re-optimisation reloads the page once; keep waiting.
  while (Date.now() < deadline)
    try {
      const handle = await page.waitForFunction(
        () =>
          globalThis.__jovieStoryState?.done && globalThis.__jovieStoryState,
        null,
        { timeout: Math.max(1, deadline - Date.now()), polling: 50 }
      );
      return await handle.jsonValue();
    } catch (error) {
      if (!/context was destroyed|navigation/i.test(String(error))) break;
    }
  return { done: false, rendered: false, errors: [] };
}

async function captureOne(
  browser,
  { storyId, theme },
  { baseUrl, timeoutMs, AxeBuilder }
) {
  const context = await browser.newContext(
    syntheticBrowser({
      viewport: { width: 1280, height: 800 },
      colorScheme: theme,
      reducedMotion: 'reduce',
    })
  );
  const errors = [];
  const record = text => {
    if (errors.length < MAX_ERRORS) errors.push(String(text).slice(0, 300));
  };
  const result = {
    storyId,
    theme,
    rendered: false,
    appliedTheme: null,
    pinnedTheme: null,
    errors,
    violations: [],
    screenshotSha256: null,
  };
  try {
    await context.addInitScript(watchStory, { key: THEME_STORAGE_KEY, theme });
    const page = await context.newPage();
    page.on('pageerror', error => record(`pageerror ${error.message}`));
    page.on('console', message => {
      if (message.type() === 'error') record(`console ${message.text()}`);
    });
    await page.goto(storyUrl(baseUrl, storyId), {
      waitUntil: 'domcontentloaded',
      timeout: timeoutMs,
    });
    const state = await waitForStory(page, timeoutMs);
    for (const error of state.errors) record(error);
    result.rendered = state.rendered && !state.errors.length;
    result.pinnedTheme = state.pinnedTheme ?? null;
    if (!result.rendered) return result;
    // Page-side callbacks (serialized, so no closures); scripts/ has no DOM lib.
    await page.evaluate(
      () => /** @type {any} */ (globalThis).document.fonts?.ready
    );
    result.appliedTheme = await page.evaluate(() => {
      const { document } = /** @type {any} */ (globalThis);
      const list = document.documentElement.classList;
      if (list.contains('dark')) return 'dark';
      return list.contains('light') ? 'light' : null;
    });
    let axe = new AxeBuilder({ page }).withTags(WCAG_22_AA_TAGS);
    for (const selector of STORYBOOK_CHROME) axe = axe.exclude(selector);
    const report = await axe.analyze();
    result.violations = report.violations.map(v => ({
      id: v.id,
      impact: v.impact ?? null,
      nodes: v.nodes.length,
    }));
    const png = await page.screenshot({ animations: 'disabled' });
    result.screenshotSha256 = createHash('sha256').update(png).digest('hex');
  } catch (error) {
    record(`capture ${error?.message ?? error}`);
  } finally {
    await context.close().catch(() => {});
  }
  return result;
}

// Vite compiles the preview on first request; warm it once so that cold
// start cannot eat the per-story timeout. The warm-up records nothing.
async function warmUp(browser, baseUrl, log) {
  const page = await browser.newPage(syntheticBrowser());
  try {
    await page.goto(`${baseUrl}/iframe.html`, { timeout: 180_000 });
    await page.waitForFunction(() => globalThis.__STORYBOOK_PREVIEW__, null, {
      timeout: 180_000,
    });
  } catch (error) {
    log(`warm-up did not finish: ${error?.message ?? error}`);
  } finally {
    await page.close().catch(() => {});
  }
}

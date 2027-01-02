import { syntheticBrowser } from './lib/synthetic-browser.cjs';
/**
 * Ad-hoc shell route crawl for design-system certification (Playwright).
 * Usage: E2E_SKIP_WEB_SERVER=1 node scripts/dsc-shell-crawl.mjs
 */

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium, devices } from 'playwright';

const OUT =
  process.env.DSC_CRAWL_OUT ?? '/opt/cursor/artifacts/dsc-shell-crawl-v2';
const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:3100';

const ROUTES = [
  { id: 'home', path: '/app' },
  { id: 'work', path: '/app/library' },
  { id: 'tasks', path: '/app/tasks' },
  { id: 'audience', path: '/app/contacts/audience' },
  { id: 'profile', path: '/app/presence' },
  { id: 'settings', path: '/app/settings/account' },
];

async function waitShell(page, shellTimeoutMs = 60_000) {
  await page.waitForLoadState('domcontentloaded');
  await page
    .locator('[data-app-shell-frame], [data-testid="app-shell-frame"]')
    .first()
    .waitFor({ state: 'visible', timeout: shellTimeoutMs })
    .catch(() => {});
  await page.waitForTimeout(shellTimeoutMs > 10_000 ? 600 : 200);
}

async function slopScan(page) {
  return page.evaluate(() => {
    const hits = [];
    const shell = document.querySelector('[data-app-shell-frame]');
    if (!shell) {
      hits.push({
        kind: 'missing-shell-frame',
        detail: 'No data-app-shell-frame on document',
      });
      return hits;
    }
    for (const field of document.querySelectorAll(
      '[data-component="composite-field"]'
    )) {
      const input = field.querySelector('input, textarea');
      if (!input) continue;
      const cs = getComputedStyle(input);
      const hasInnerRing =
        cs.boxShadow !== 'none' && cs.boxShadow.includes('rgb');
      const hasInnerBorder =
        parseFloat(cs.borderWidth) > 0 && cs.borderStyle !== 'none';
      const nestedInput = field.querySelector(
        'input:not([data-host-drawn]), textarea:not([data-host-drawn])'
      );
      if (nestedInput || (hasInnerRing && hasInnerBorder)) {
        hits.push({
          kind: 'composite-search-double-chrome',
          detail: {
            hostDrawn: input.hasAttribute('data-host-drawn'),
            hasInnerRing,
            hasInnerBorder,
            testId:
              input.getAttribute('data-app-search-field') ??
              input.getAttribute('aria-label') ??
              (input instanceof HTMLInputElement ? input.placeholder : ''),
          },
        });
      }
    }
    document
      .querySelectorAll('input[type="text"], input[type="search"]')
      .forEach(input => {
        if (input.closest('[data-component="composite-field"]')) return;
        const cls = input.className ?? '';
        if (/focus-visible:ring-/.test(cls) && /border/.test(cls)) {
          hits.push({
            kind: 'raw-input-border-plus-ring',
            detail:
              input.getAttribute('aria-label') ??
              (input instanceof HTMLInputElement ? input.placeholder : ''),
          });
        }
      });
    const toolbar = document.querySelector('[data-page-toolbar]');
    if (
      toolbar &&
      !toolbar.querySelector(
        '[data-page-toolbar-divider], [data-page-toolbar-filter-chips]'
      )
    ) {
      const search = toolbar.querySelector('[data-app-search-field]');
      if (!search && toolbar.textContent?.includes('Search')) {
        hits.push({ kind: 'toolbar-noncanonical-search', detail: 'text only' });
      }
    }
    return hits;
  });
}

async function bootstrapAuth(context) {
  const page = await context.newPage();
  const enterUrl = `${BASE}/api/dev/test-auth/enter?persona=creator-ready&redirect=${encodeURIComponent('/app')}&session=better-auth`;
  const enter = await page.request.get(enterUrl, {
    maxRedirects: 0,
    timeout: 120_000,
  });
  if (enter.status() !== 303) {
    const body = await enter.text().catch(() => '');
    await page.close();
    return {
      ok: false,
      reason: `test-auth enter status=${enter.status()} body=${body.slice(0, 200)}`,
    };
  }
  await page.goto(`${BASE}/app`, {
    waitUntil: 'domcontentloaded',
    timeout: 120_000,
  });
  const shell = await page
    .locator('[data-app-shell-frame]')
    .first()
    .isVisible()
    .catch(() => false);
  const finalUrl = page.url();
  await page.close();
  return {
    ok: shell,
    reason: shell ? null : `finalUrl=${finalUrl}`,
    finalUrl,
  };
}

async function crawlViewport(browser, label, viewport, authBootstrap) {
  const context = await browser.newContext(
    syntheticBrowser({
      ...viewport,
      reducedMotion: 'reduce',
      // The iPhone preset sends a real phone's user agent (JOV-16049).
      extraHTTPHeaders: { 'x-synthetic-monitoring': 'dsc-shell-crawl' },
    })
  );
  if (authBootstrap?.ok) {
    await bootstrapAuth(context);
  }
  const page = await context.newPage();
  const routeRows = [];

  for (const route of ROUTES) {
    const row = {
      viewport: label,
      ...route,
      slop: [],
      ok: false,
      authBootstrap,
      status: 0,
      finalUrl: '',
      screenshot: '',
      error: undefined,
    };
    try {
      const resp = await page.goto(`${BASE}${route.path}`, {
        waitUntil: 'commit',
        timeout: 90_000,
      });
      await waitShell(page, authBootstrap?.ok ? 60_000 : 8_000);
      row.status = resp?.status() ?? 0;
      row.finalUrl = page.url();
      row.ok =
        row.status < 400 &&
        !row.finalUrl.includes('/signin') &&
        row.finalUrl.includes('/app');
      row.slop = await slopScan(page);
      const shot = path.join(OUT, `${label}-${route.id}.png`);
      await page.screenshot({ path: shot, fullPage: false });
      row.screenshot = shot;
    } catch (e) {
      row.error = String(e);
    }
    routeRows.push(row);
  }

  await context.close();
  return routeRows;
}

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ headless: true });
const probe = await browser.newContext(
  syntheticBrowser({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  })
);
const authBootstrap = await bootstrapAuth(probe);
await probe.close();

const desktop = await crawlViewport(
  browser,
  'desktop-1440',
  { viewport: { width: 1440, height: 900 } },
  authBootstrap
);
const mobile = await crawlViewport(
  browser,
  'mobile-390',
  { ...devices['iPhone 13'] },
  authBootstrap
);
await browser.close();

const report = {
  base: BASE,
  crawledAt: new Date().toISOString(),
  routes: ROUTES.map(r => r.path),
  authBootstrap,
  results: [...desktop, ...mobile],
};
await writeFile(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));

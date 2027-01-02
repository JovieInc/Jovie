import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { PlaywrightTestConfig } from '@playwright/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const webRoot = resolve(import.meta.dirname, '../../..');
const HEADER = 'x-synthetic-monitoring';
const files = readdirSync(webRoot);
const playwrightConfigs = files.filter(name =>
  /^playwright\..*config.*\.ts$/.test(name)
);
const lighthouseConfigs = files.filter(
  name => /^\.lighthouserc.*\.json$/.test(name) && !name.includes('.build.')
);

const load = async (name: string): Promise<PlaywrightTestConfig> => {
  vi.resetModules();
  const loaded = await import(pathToFileURL(resolve(webRoot, name)).href);
  return loaded.default;
};

const headerNames = (config: PlaywrightTestConfig) =>
  Object.keys(config.use?.extraHTTPHeaders ?? {}).map(name =>
    name.toLowerCase()
  );

const isLocal = (baseURL: string | undefined) =>
  !baseURL || /^(localhost|127\.0\.0\.1)$/.test(new URL(baseURL).hostname);

describe('test runs against a deployed site mark themselves (JOV-16049)', () => {
  beforeEach(() => {
    vi.stubEnv('BASE_URL', 'https://jov.ie');
    vi.stubEnv('VERCEL_AUTOMATION_BYPASS_SECRET', undefined);
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each(playwrightConfigs)('%s', async name => {
    const config = await load(name);
    if (isLocal(config.use?.baseURL)) return;
    expect(headerNames(config)).toContain(HEADER);
    for (const project of config.projects ?? []) {
      if (project.use?.extraHTTPHeaders) {
        expect(headerNames(project)).toContain(HEADER);
      }
    }
  });

  it('covers the configs that CI points at a deployed site', async () => {
    for (const name of [
      'playwright.config.ts',
      'playwright.config.smoke.ts',
      'playwright.config.nightly.ts',
      'playwright.config.noauth.ts',
      'playwright.admin-page-shots.config.ts',
      'playwright.synthetic.config.ts',
    ]) {
      const config = await load(name);
      expect(config.use?.baseURL, name).toBe('https://jov.ie');
    }
  });

  it('leaves local runs unmarked so they exercise counting', async () => {
    vi.stubEnv('BASE_URL', 'http://localhost:3100');
    expect(headerNames(await load('playwright.config.ts'))).not.toContain(
      HEADER
    );
  });

  it.each(lighthouseConfigs)('%s', name => {
    const config = JSON.parse(readFileSync(resolve(webRoot, name), 'utf8'));
    expect(config.ci.collect.settings?.extraHeaders).toEqual({
      [HEADER]: 'lighthouse',
    });
  });
});

// Scan launchers AND context factories. Several tools accept a Browser from
// another file. A marker on one context cannot cover the next fresh context.
it('marks every standalone browser context, including workflow scripts', () => {
  const root = resolve(webRoot, '../..');
  const files = execFileSync(
    'git',
    [
      'grep',
      '-lE',
      '\\.(launch|launchPersistentContext|connectOverCDP|newContext|newPage)\\s*\\(',
      '--',
      '*.ts',
      '*.tsx',
      '*.mts',
      '*.js',
      '*.mjs',
      '*.cjs',
      '*.yml',
      '*.yaml',
      ':!.agents/**',
      ':!*.test.*',
    ],
    { cwd: root, encoding: 'utf8' }
  )
    .trim()
    .split('\n');
  // These launchers render local HTML, third-party sites or isolated
  // Storybook stories. A new deployed navigation must use the shared helper.
  const isolated = new Set([
    '.github/scripts/pr-visual-capture-browser.mjs',
    'apps/web/scripts/capture-changelog-pictures.mjs',
    'apps/web/scripts/capture-presence-photo-sync-evidence.mjs',
    'apps/web/scripts/chat-speed-browser.mjs',
    'apps/web/scripts/linear-compare/auth-linear-simple.ts',
    'apps/web/scripts/linear-compare/auth-linear.ts',
    'apps/web/scripts/linear-compare/extract-linear-tokens.ts',
    'apps/web/scripts/match-linear-surfaces.mjs',
    'apps/web/scripts/pending-dashboard.ts',
    'apps/web/scripts/run-interaction-latency-audit.ts',
    'apps/web/scripts/verify-design.mjs',
    'apps/web/test-homepage-playwright.js',
    'apps/web/tests/unit/billing/payment-proof-screens.ts',
    'scripts/component-rendered-evaluator.mjs',
    'scripts/investor-deck/build.mjs',
    'scripts/knowledge/fetch.ts',
    'scripts/lib/component-story-browser.mjs',
    'scripts/lib/component-story-workers.mjs',
    'scripts/pen-review/render-html.mjs',
  ]);
  const gaps: string[] = [];
  for (const file of files) {
    const source = readFileSync(resolve(root, file), 'utf8');
    if (isolated.has(file)) {
      expect(source, file).not.toMatch(
        /(?:https?:\/\/[^/]*jov\.ie|process\.env\.(?:BASE_URL|DASHBOARD_URL|OUR_URL))/
      );
      continue;
    }
    if (
      /\.(?:launch|launchPersistentContext|connectOverCDP)\s*\(/.test(source) &&
      !source.includes('synthetic-browser.cjs')
    )
      gaps.push(file);
    if (!/^(scripts\/|\.github\/|apps\/[^/]+\/scripts\/)/.test(file)) continue;
    if (
      /\bbrowser\.new(?:Context|Page)\(\s*(?!\s*syntheticBrowser\()/.test(
        source
      ) &&
      !source.includes('page.setExtraHTTPHeaders(syntheticHeaders(')
    )
      gaps.push(file + ' (context)');
  }
  // Exact local/delegating exceptions. Removing an exception must shrink this list.
  expect(gaps.sort()).toEqual([
    'apps/desktop/scripts/startup-budget.mjs', // native launcher
    'apps/extension/scripts/smoke.mjs', // intercepted extension fixture
    'apps/ios/scripts/app-store-graphics.mjs', // setContent only
    'apps/ios/scripts/app-store-graphics.mjs (context)',
    'apps/web/lib/share/destinations.ts', // share action
    'apps/web/scripts/performance-signup.ts', // local perf harness
    'apps/web/scripts/performance-signup.ts (context)',
    'apps/web/scripts/release-browser-traffic-receipt.ts', // delegates contexts to performance scripts
    'apps/web/tests/unit/fixtures/product-crawl-network.mjs', // loopback
    'scripts/agent-browser/cdp.cjs', // CDP attach for agent:read fixtures
    'scripts/agent-browser/read.mjs',
    'scripts/agent-browser/read.mjs (context)',
    'scripts/component-live-storybook-browser.mjs', // component-story-workers
    'scripts/invariants/pen-still-diff.mjs', // clef-screenshot-capture
    'scripts/lib/owned-process.mjs', // opens the caller's browser; each caller's context is checked here
    'scripts/owned-process-guard.mjs', // a search pattern, opens nothing
  ]);
});
it('reads only supported platform signals for visitor classification', () => {
  for (const name of [
    'lib/acquisition/synthetic-traffic.ts',
    'lib/utils/bot-detection.ts',
    'app/api/chat/onboarding-handler.ts',
    'lib/utils/ip-extraction.ts',
  ]) {
    expect(readFileSync(resolve(webRoot, name), 'utf8'), name).not.toMatch(
      /(?:vercel|cf)-ip-asn/i
    );
  }
});

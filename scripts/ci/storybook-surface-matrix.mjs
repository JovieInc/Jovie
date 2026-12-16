import { posix, resolve } from 'node:path';
import {
  captureStoryId,
  storyCaptureRoute,
  watchCaptureStory,
} from '../../.github/scripts/pr-visual-story-capture.mjs';
import {
  COVERAGE_ROOTS,
  listComponentsInRoot,
} from '../component-ship-policy.mjs';
import {
  SCREEN_REGISTRY,
  SCREEN_REGISTRY_ISSUES,
} from '../invariants/screen-registry.mjs';
import { readCertificationRegistry } from '../lib/component-certification-registry.mjs';

const root = resolve(import.meta.dirname, '../..');

export function surfaceMatrix(
  entries,
  components,
  screens,
  routeFor = storyCaptureRoute
) {
  const stories = new Map();
  for (const entry of Object.values(entries)) {
    if (entry.type !== 'story') continue;
    const source = posix
      .join('apps/web', entry.importPath)
      .replace(/\.stories\.[jt]sx?$/, '.tsx')
      .toLowerCase();
    const current = stories.get(source);
    if (!current || entry.id.endsWith('--default'))
      stories.set(source, entry.id);
  }
  const rows = new Map();
  const unbound = [];
  function bind(surface, sources) {
    for (const source of sources) {
      const route = routeFor(source);
      const id =
        (route && captureStoryId(route)) || stories.get(source.toLowerCase());
      if (!id) continue;
      if (entries[id]?.type !== 'story') {
        throw new Error(`${surface}: missing Storybook story ${id}`);
      }
      if (!rows.has(id)) rows.set(id, []);
      rows.get(id).push(surface);
      return;
    }
    unbound.push(surface);
  }
  const paths = new Set();
  for (const component of components) {
    if (component.endsWith('/')) {
      for (const dir of COVERAGE_ROOTS) {
        if (
          !`${dir}/`.startsWith(component) &&
          !component.startsWith(`${dir}/`)
        )
          continue;
        for (const { sourceRel } of listComponentsInRoot(dir, root)) {
          if (sourceRel.startsWith(component)) paths.add(sourceRel);
        }
      }
    } else paths.add(component);
  }
  for (const path of paths) bind(path, [path]);
  for (const screen of screens) {
    if (screen.platform !== 'web' || screen.excluded) continue;
    bind(
      screen.id,
      screen.sources.flatMap(source =>
        source.endsWith('/')
          ? [`${source}page.tsx`, `${source}layout.tsx`]
          : [source]
      )
    );
  }
  return {
    cases: [...rows.keys()]
      .sort()
      .map(id => ({ id, surfaces: rows.get(id).sort() })),
    unbound: unbound.sort(),
  };
}

export function shardCases(cases, shard, count) {
  if (
    !Number.isInteger(shard) ||
    !Number.isInteger(count) ||
    shard < 1 ||
    shard > count ||
    cases.length < count
  ) {
    throw new Error(
      `Invalid Storybook shard ${shard}/${count} for ${cases.length} stories`
    );
  }
  return cases.filter((_, index) => index % count === shard - 1);
}

export async function loadMatrix(origin) {
  const { registry, errors } = readCertificationRegistry(root);
  const issues = [...errors, ...SCREEN_REGISTRY_ISSUES];
  if (issues.length) throw new Error(issues.join('\n'));
  const response = await fetch(new URL('/index.json', origin), {
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`Storybook index: ${response.status}`);
  const { entries } = await response.json();
  return surfaceMatrix(entries, Object.keys(registry.gates), SCREEN_REGISTRY);
}

export async function renderSurface(browser, origin, id) {
  const page = await browser.newPage({
    colorScheme: 'dark',
    reducedMotion: 'reduce',
    locale: 'en-US',
    timezoneId: 'UTC',
    serviceWorkers: 'block',
  });
  try {
    await page.route(
      url => url.origin !== origin,
      route => route.abort('blockedbyclient')
    );
    await page.routeWebSocket(
      url => url.host !== new URL(origin).host,
      socket => socket.close()
    );
    await page.clock.setFixedTime(new Date('2026-01-15T12:00:00Z'));
    await watchCaptureStory(page, id);
    await page.goto(
      `${origin}/iframe.html?viewMode=story&id=${encodeURIComponent(id)}&globals=theme:dark`,
      { waitUntil: 'domcontentloaded' }
    );
    await page.waitForFunction(() => {
      const state = globalThis.__jovieVisualStory;
      return state?.rendered || state?.error;
    });
    await page.waitForFunction(
      () => globalThis.document.fonts.status === 'loaded'
    );
    await page.evaluate(async () => {
      const state = globalThis.__jovieVisualStory;
      if (state.error) throw new Error(state.error);
      const fonts = globalThis.document.fonts;
      await fonts.ready;
      for (const font of fonts) {
        if (font.status === 'error')
          throw new Error(`Font failed: ${font.family}`);
      }
    });
  } finally {
    await page.close();
  }
}

if (import.meta.main) {
  const { chromium } = await import('@playwright/test');
  const origin = new URL(
    process.env.STORYBOOK_BASE_URL ?? 'http://localhost:6006'
  ).origin;
  const { cases, unbound } = await loadMatrix(origin);
  const shard = Number(process.env.STORYBOOK_SHARD);
  const selected = shardCases(cases, shard, 6);
  console.log(
    `${selected.length}/${cases.length} Storybook renders; ${unbound.length} declarations without a Storybook binding`
  );
  if (shard === 1 && unbound.length)
    console.warn(`::warning::No Storybook binding for ${unbound.join(', ')}`);
  const browser = await chromium.launch();
  try {
    for (const { id, surfaces } of selected) {
      try {
        await renderSurface(browser, origin, id);
      } catch (error) {
        console.error(
          `Storybook surface ${id} (${surfaces.join(', ')}): ${error.message}`
        );
        process.exitCode = 1;
      }
    }
  } finally {
    await browser.close();
  }
}

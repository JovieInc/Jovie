/**
 * Signed-in app crawl: finds every creator screen by following links from the
 * app itself plus the route list, opens each tab, menu, panel and dialog it
 * can reach, and photographs all of it at Mac window size.
 *
 * product-crawl covers production as a stranger, so nothing walked the
 * signed-in app. This does, over the seeded CI database, with invented data.
 * It judges nothing by itself: pictures and crawl.json go out as an artifact.
 * Operator pages (/app/ov) are left out; the artifact is public.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { ensureSignedInUser } from '../helpers/auth';
import {
  type CrawlCatalog,
  seedCrawlCatalog,
  serveCrawlCovers,
} from './utils/app-crawl-seed';
import { installElectronRuntime } from './utils/electron-titlebar-runtime';

const catalog: CrawlCatalog =
  process.env.E2E_TEST_AUTH_PERSONA === 'creator-ready' ? 'heavy' : 'empty';
const OUT = path.join('test-results', `app-crawl-${catalog}`);
const BUDGET_MS = 20 * 60_000;
const WORKERS = 4;
const MAX_CLICKS = 16;
const MAC = { width: 1470, height: 920 };
const SMALL_MAC = { width: 1190, height: 775 };

const UUID = /[0-9a-f]{8}-[0-9a-f-]{27}/gi;
/** Leaves the app, ends the session, or spends: not a screen. */
const SKIP_LABEL =
  /sign out|log ?out|checkout|subscribe|upgrade|start trial|pay |google|spotify\.com|download/i;

interface Shot {
  readonly file: string;
  readonly path: string;
  readonly finalPath: string;
  readonly via: string;
  readonly facts: Record<string, unknown>;
}

function routeList(): string[] {
  const lines = readFileSync(
    path.join(__dirname, 'utils', 'app-crawl-routes.json'),
    'utf8'
  );
  return JSON.parse(lines) as string[];
}

const slug = (value: string) =>
  value
    .replace(UUID, 'id')
    .toLowerCase()
    .replace(/^\/app\/?/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 70) || 'home';

function normalize(href: string, base: string): string | null {
  const url = new URL(href, base);
  if (url.origin !== new URL(base).origin) return null;
  if (!/^\/app(\/|$)/.test(url.pathname)) return null;
  if (/^\/app\/(ov|admin)(\/|$)/.test(url.pathname)) return null;
  url.searchParams.sort();
  return url.pathname + url.search;
}

async function settle(page: Page) {
  await page
    .waitForFunction(
      () =>
        document.querySelector('main') !== null &&
        [
          ...document.querySelectorAll(
            '[data-slot="skeleton"],.skeleton,.animate-pulse,[aria-busy="true"]'
          ),
        ].every(node => {
          const box = node.getBoundingClientRect();
          return box.width === 0 || box.height === 0;
        }),
      undefined,
      { timeout: 9_000 }
    )
    .catch(() => undefined);
  await page.waitForTimeout(450);
}

async function facts(page: Page) {
  return page.evaluate(() => {
    const seen = (node: Element) => {
      const box = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      return (
        box.width > 1 &&
        box.height > 1 &&
        box.bottom > 0 &&
        box.top < innerHeight &&
        box.right > 0 &&
        box.left < innerWidth &&
        style.visibility !== 'hidden' &&
        style.opacity !== '0'
      );
    };
    const text = (node: Element) =>
      (node.textContent ?? '').replace(/\s+/g, ' ').trim();
    const sizes: Record<string, number> = {};
    const cut: string[] = [];
    let boxes = 0;
    for (const node of document.querySelectorAll('body *')) {
      if (!seen(node)) continue;
      const style = getComputedStyle(node);
      const own = [...node.childNodes].some(
        child => child.nodeType === 3 && (child.textContent ?? '').trim()
      );
      if (own) {
        sizes[style.fontSize] = (sizes[style.fontSize] ?? 0) + 1;
        if (node.scrollWidth > node.clientWidth + 1 && node.clientWidth > 0)
          cut.push(text(node).slice(0, 80));
      }
      if (
        Number.parseFloat(style.borderTopWidth) > 0 &&
        Number.parseFloat(style.borderLeftWidth) > 0 &&
        !/rgba\(.*, 0\)|transparent/.test(style.borderTopColor)
      )
        boxes += 1;
    }
    const main = document.querySelector('main');
    return {
      headings: [...document.querySelectorAll('h1,h2,h3')]
        .filter(seen)
        .map(node => `${node.tagName} ${text(node).slice(0, 70)}`)
        .slice(0, 14),
      sizes,
      cut: cut.slice(0, 12),
      cutCount: cut.length,
      boxes,
      unnamed: [...document.querySelectorAll('button,a[href]')].filter(
        node =>
          seen(node) &&
          !text(node) &&
          !node.getAttribute('aria-label') &&
          !node.getAttribute('title') &&
          !node.querySelector('img[alt]:not([alt=""]),svg title')
      ).length,
      loading: [
        ...document.querySelectorAll(
          '[data-slot="skeleton"],.skeleton,.animate-pulse'
        ),
      ].filter(seen).length,
      overflowX:
        document.documentElement.scrollWidth > innerWidth + 1 ||
        (main !== null && main.scrollWidth > main.clientWidth + 1),
      words: main ? text(main).split(' ').length : 0,
      error:
        /something went wrong|couldn.t load|could not load|failed to|unavailable|try again/i.test(
          main ? text(main) : ''
        ),
    };
  });
}

/** What is open and where, so a click that changes nothing takes no picture. */
const state = (page: Page) =>
  page.evaluate(() => {
    const open = [
      ...document.querySelectorAll(
        '[role="dialog"],[role="menu"],[role="listbox"],[data-state="open"],[aria-expanded="true"],[aria-selected="true"],[aria-pressed="true"]'
      ),
    ]
      .filter(node => node.getBoundingClientRect().width > 0)
      .map(node => (node.textContent ?? '').replace(/\s+/g, ' ').slice(0, 60));
    const main = document.querySelector('main');
    return `${location.pathname}${location.search}|${open.join('~')}|${Math.round((main?.innerText.length ?? 0) / 25)}`;
  });

const TRIGGERS =
  'button:visible, [role="tab"]:visible, tbody tr:visible, [role="row"]:visible, [role="button"]:visible, [role="switch"]:visible, summary:visible';

async function triggers(page: Page, scope: string) {
  return page.locator(scope).evaluate(
    (root, selector) => {
      const names = new Map<string, number>();
      const picks: { index: number; name: string; kind: string }[] = [];
      [...root.querySelectorAll(selector)].forEach((node, index) => {
        const box = node.getBoundingClientRect();
        if (box.width < 2 || box.height < 2) return;
        if (node.matches(':disabled,[aria-disabled="true"]')) return;
        const kind =
          node.tagName === 'TR'
            ? 'row'
            : (node.getAttribute('role') ?? node.tagName.toLowerCase());
        const label = (
          node.getAttribute('aria-label') ??
          node.textContent ??
          ''
        )
          .replace(/\s+/g, ' ')
          .trim();
        // One row stands for every row; one "More" stands for every "More".
        const key =
          kind === 'row'
            ? 'row'
            : label.replace(/["“”'].*["“”']|for .*$|\d+/g, '').slice(0, 40);
        const count = names.get(key) ?? 0;
        names.set(key, count + 1);
        if (kind === 'row' ? count !== 2 : count > 0) return;
        picks.push({
          index,
          name: label.slice(0, 60) || `unnamed ${kind}`,
          kind,
        });
      });
      return picks;
    },
    TRIGGERS.replaceAll(':visible', '')
  );
}

async function crawl(context: BrowserContext, base: string) {
  mkdirSync(OUT, { recursive: true });
  const deadline = Date.now() + BUDGET_MS;
  const shots: Shot[] = [];
  const problems: string[] = [];
  const queued = new Set<string>();
  const queue: { path: string; via: string }[] = [];
  const landed = new Set<string>();
  const perPattern = new Map<string, number>();
  const links = new Map<string, string>();

  const enqueue = (target: string, via: string) => {
    if (queued.has(target)) return;
    const pattern = target.replace(UUID, ':id');
    const count = perPattern.get(pattern) ?? 0;
    if (count >= (pattern.includes(':id') ? 2 : 1)) return;
    perPattern.set(pattern, count + 1);
    queued.add(target);
    queue.push({ path: target, via });
  };
  enqueue('/app', 'start');
  for (const route of routeList()) enqueue(route, 'route list');

  const open = async (page: Page, target: string) => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        await page.goto(base + target, {
          waitUntil: 'domcontentloaded',
          timeout: 30_000,
        });
        await settle(page);
        return true;
      } catch (error) {
        if (attempt === 1)
          problems.push(`${target}: ${String(error).split('\n')[0]}`);
      }
    }
    return false;
  };
  const here = (page: Page) => {
    const url = new URL(page.url());
    return url.pathname + url.search;
  };
  const shoot = async (page: Page, target: string, via: string, tag = '') => {
    const file = `${slug(target)}${tag ? `--${tag}` : ''}.png`;
    await page.screenshot({
      path: path.join(OUT, file),
      animations: 'disabled',
      timeout: 15_000,
    });
    shots.push({
      file,
      path: target,
      finalPath: here(page),
      via,
      facts: await facts(page),
    });
  };
  const collect = async (page: Page, from: string) => {
    const hrefs = await page
      .locator('a[href]')
      .evaluateAll(nodes =>
        nodes.map(
          node => (node as HTMLAnchorElement).getAttribute('href') ?? ''
        )
      );
    for (const href of hrefs) {
      const target = href && normalize(href, base);
      if (!target) continue;
      if (!links.has(target)) links.set(target, from);
      enqueue(target, `link on ${from}`);
    }
  };

  const press = async (
    page: Page,
    target: string,
    scope: string,
    limit: number,
    prefix: string
  ) => {
    const picks = (await triggers(page, scope))
      .filter(pick => !SKIP_LABEL.test(pick.name))
      .slice(0, limit);
    for (const [order, pick] of picks.entries()) {
      if (Date.now() > deadline) return;
      if (order > 0 && !(await open(page, target))) return;
      const before = await state(page);
      const node = page
        .locator(scope)
        .locator(TRIGGERS.replaceAll(':visible', ''))
        .nth(pick.index);
      try {
        await node.click({ timeout: 2_500 });
      } catch {
        problems.push(`${target}: could not press "${pick.name}"`);
        continue;
      }
      await page.waitForTimeout(500);
      await settle(page);
      if ((await state(page)) === before) continue;
      await shoot(
        page,
        target,
        `${pick.kind}: ${pick.name}`,
        `${prefix}${String(order).padStart(2, '0')}-${slug(pick.name).slice(0, 36)}`
      );
      await collect(page, `${target} > ${pick.name}`);
    }
  };

  const visit = async (page: Page, item: { path: string; via: string }) => {
    await page.setViewportSize(MAC);
    if (!(await open(page, item.path))) return;
    const final = normalize(page.url(), base) ?? here(page);
    if (landed.has(final)) {
      shots.push({
        file: '',
        path: item.path,
        finalPath: final,
        via: `${item.via} (same screen)`,
        facts: {},
      });
      return;
    }
    landed.add(final);
    queued.add(final);
    await shoot(page, item.path, item.via);
    await collect(page, final);
    await page.setViewportSize(SMALL_MAC);
    await page.waitForTimeout(400);
    await shoot(page, item.path, 'window 1190x775', 'small');
    await page.setViewportSize(MAC);
    const scrolled = await page.evaluate(() => {
      const areas = [...document.querySelectorAll('main, main *')].filter(
        node =>
          node.scrollHeight > node.clientHeight + 120 &&
          node.clientHeight > 300 &&
          /auto|scroll/.test(getComputedStyle(node).overflowY)
      );
      for (const area of areas) area.scrollTop = area.scrollHeight;
      return areas.length > 0;
    });
    if (scrolled) {
      await page.waitForTimeout(500);
      await shoot(page, item.path, 'scrolled to the end', 'end');
      await open(page, item.path);
    }
    await press(page, item.path, 'main', MAX_CLICKS, '');
  };

  // The shell's own controls once: sidebar, search, bell, account menu.
  const shell = await context.newPage();
  await shell.setViewportSize(MAC);
  if (await open(shell, '/app/chat'))
    await press(shell, '/app/chat', 'body', 30, 'shell-');
  await shell.close();

  let busy = 0;
  await Promise.all(
    Array.from({ length: WORKERS }, async () => {
      const page = await context.newPage();
      page.on('pageerror', error =>
        problems.push(`${here(page)}: ${error.message.slice(0, 160)}`)
      );
      page.on('dialog', dialog => dialog.dismiss().catch(() => undefined));
      while (Date.now() < deadline) {
        const item = queue.shift();
        if (!item) {
          if (busy === 0) break;
          await page.waitForTimeout(400);
          continue;
        }
        busy += 1;
        try {
          await visit(page, item);
        } catch (error) {
          problems.push(`${item.path}: ${String(error).split('\n')[0]}`);
        } finally {
          busy -= 1;
        }
      }
      await page.close();
    })
  );

  writeFileSync(
    path.join(OUT, 'crawl.json'),
    JSON.stringify(
      {
        catalog,
        unvisited: queue.map(item => item.path),
        links: Object.fromEntries(links),
        problems: [...new Set(problems)],
        shots,
      },
      null,
      1
    )
  );
  console.log(
    `crawl ${catalog}: ${landed.size} screens, ${shots.length} pictures, ${queue.length} left, ${problems.length} problems`
  );
}

test(`crawl the signed-in app (${catalog} catalog)`, async ({
  page,
  context,
  baseURL,
}) => {
  expect(
    process.env.E2E_USE_TEST_AUTH_BYPASS,
    'the crawl signs in as an invented artist'
  ).toBe('1');
  test.setTimeout(BUDGET_MS + 4 * 60_000);
  const base = baseURL ?? 'http://localhost:3100';
  await seedCrawlCatalog(catalog);
  await serveCrawlCovers(page);
  await installElectronRuntime(page);
  await ensureSignedInUser(page);
  await context.addInitScript(() => {
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: {},
    });
    document.documentElement.dataset.desktopRuntime = 'electron';
  });
  await crawl(context, base);
});

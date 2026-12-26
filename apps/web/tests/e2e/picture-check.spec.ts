import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  type Browser,
  type BrowserContext,
  expect,
  type Page,
  test,
} from '@playwright/test';
import {
  type Capture,
  type Defect,
  differenceMap,
  differentParts,
  isApproved,
  isBlank,
  judge,
  newDefects,
  TILE,
  type Verdict,
  verdictMessage,
} from './utils/picture-check';
import { findErrorCopy } from './utils/visual-capture-copy';

/**
 * Picture check for the homepage (JOV-17579), rewritten on 2026-12-26.
 *
 * It renders main and the change side by side and judges the change with
 * utils/picture-check.ts: a page that breaks fails, a new design does not.
 * There are no saved pictures, so nothing has to be refreshed.
 *
 *   BASE_URL                 the change, served where its build points
 *   PICTURE_CHECK_BEFORE_URL main, served on another port
 *   PICTURE_CHECK_BASE_SHA   the main commit it was built from
 *   PICTURE_CHECK_HEAD_SHA   the commit an approval must match; leave it out in
 *                            the merge queue, where the pull request already did
 *
 * The last block breaks the real page on purpose and restyles it on purpose,
 * so every run also proves that the check still tells the two apart.
 */

const BEFORE_URL = process.env.PICTURE_CHECK_BEFORE_URL ?? '';
const BASE_SHA = process.env.PICTURE_CHECK_BASE_SHA ?? '';
const HEAD_SHA = process.env.PICTURE_CHECK_HEAD_SHA ?? '';
const REPO_ROOT = resolve(__dirname, '../../../..');

const SCREENS = [
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1728, height: 1117 },
  { width: 2560, height: 1440 },
] as const;
type Screen = (typeof SCREENS)[number];

/** Where a visitor starts: claiming a page or signing up. */
const MAIN_ACTION = [
  'a[href^="/start"]',
  'a[href^="/signup"]',
  'a[href^="/sign-up"]',
  'a[href^="/claim"]',
  'form button[type="submit"]',
].join(', ');
const LOADING =
  '[data-slot="skeleton"], .skeleton, .animate-pulse, [aria-busy="true"], [data-state="loading"]';
const PAGE_FILES = new Set(['stylesheet', 'script', 'image', 'font']);

test.use({ storageState: { cookies: [], origins: [] } });

async function openContext(
  browser: Browser,
  origin: string,
  serveFrom: string,
  screen: Screen
): Promise<BrowserContext> {
  const context = await browser.newContext({
    viewport: screen,
    reducedMotion: 'reduce',
    colorScheme: 'dark',
  });
  // Both builds point at one origin. Main is served on another port, so its
  // page keeps that origin and only the requests move.
  if (serveFrom !== origin)
    await context.route(`${origin}/**`, route =>
      route.continue({ url: route.request().url().replace(origin, serveFrom) })
    );
  for (const path of ['profile/view', 'audience/visit', 'track'])
    await context.route(`**/api/${path}`, route =>
      route.fulfill({ status: 200, body: '{}' })
    );
  return context;
}

/** Waits for fonts and for every picture a visitor passes while scrolling. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const pause = (ms: number) => new Promise(done => setTimeout(done, ms));
    await document.fonts.ready;
    const step = Math.max(200, Math.floor(innerHeight * 0.8));
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
      scrollTo(0, y);
      await pause(60);
    }
    scrollTo(0, 0);
    const deadline = Date.now() + 15_000;
    const waiting = (image: HTMLImageElement) =>
      image.src !== '' && !image.complete && image.offsetParent !== null;
    while (Date.now() < deadline && [...document.images].some(waiting))
      await pause(100);
    await pause(300);
  });
}

async function readDefects(page: Page): Promise<Defect[]> {
  const facts = await page.evaluate(
    ({ mainAction, loading }) => {
      const shown = (element: Element) => {
        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return (
          box.width > 0 &&
          box.height > 0 &&
          style.visibility !== 'hidden' &&
          Number(style.opacity) > 0.05
        );
      };
      const name = (element: Element) =>
        (element.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40) ||
        element.tagName.toLowerCase();
      const actions = [...document.querySelectorAll(mainAction)].filter(
        element => {
          const box = element.getBoundingClientRect();
          return shown(element) && box.top >= 0 && box.bottom <= innerHeight;
        }
      );
      const usable = actions.filter(element => {
        const box = element.getClientRects()[0];
        if (!box || box.left < -1 || box.right > innerWidth + 1) return false;
        return element.contains(
          document.elementFromPoint(
            box.left + box.width / 2,
            box.top + box.height / 2
          )
        );
      });
      return {
        headline: [...document.querySelectorAll('h1')].some(shown),
        actions: actions.map(name),
        usable: usable.length,
        overflow:
          Math.max(
            document.documentElement.scrollWidth,
            document.body.scrollWidth
          ) - innerWidth,
        images: [...document.images]
          .filter(image => image.src && image.complete && !image.naturalWidth)
          .map(image => new URL(image.src).pathname.slice(-60)),
        loading: [...document.querySelectorAll(loading)].filter(shown).length,
        text: document.body.innerText,
      };
    },
    { mainAction: MAIN_ACTION, loading: LOADING }
  );
  const defects: Defect[] = [];
  if (!facts.headline)
    defects.push({ kind: 'no-headline', detail: 'no visible headline' });
  if (facts.actions.length === 0)
    defects.push({
      kind: 'no-main-action',
      detail: 'nothing to press on the first screen',
    });
  else if (facts.usable === 0)
    defects.push({
      kind: 'main-action-blocked',
      detail: `"${facts.actions[0]}" is covered or cut off`,
    });
  if (facts.overflow > 1)
    defects.push({
      kind: 'sideways-scroll',
      detail: `${facts.overflow}px wider than the screen`,
    });
  for (const image of facts.images)
    defects.push({ kind: 'broken-image', detail: image });
  if (facts.loading > 0)
    defects.push({
      kind: 'still-loading',
      detail: `${facts.loading} placeholders never filled`,
    });
  const errorCopy = findErrorCopy(facts.text);
  if (errorCopy) defects.push({ kind: 'error-copy', detail: errorCopy });
  return defects;
}

/** Names what sits in the middle of each tile of the first screen. */
const readParts = (page: Page) =>
  page.evaluate(tile => {
    const parts: string[] = [];
    for (let y = tile / 2; y - tile / 2 < innerHeight; y += tile)
      for (let x = tile / 2; x - tile / 2 < innerWidth; x += tile) {
        const element = document.elementFromPoint(
          Math.min(x, innerWidth - 1),
          Math.min(y, innerHeight - 1)
        );
        const picture =
          element instanceof HTMLImageElement
            ? new URL(element.currentSrc || element.src).search.slice(0, 90)
            : '';
        const text = element?.childElementCount
          ? ''
          : (element?.textContent ?? '').trim().slice(0, 40);
        parts.push(
          element
            ? `${element.tagName.toLowerCase()} ${picture || text}`.trim()
            : ''
        );
      }
    return parts;
  }, TILE);

const shoot = (page: Page) =>
  page.screenshot({ animations: 'disabled', caret: 'hide' });

/** `change` alters the loaded page; only the self-test below passes one. */
async function capture(
  context: BrowserContext,
  origin: string,
  change?: (page: Page) => Promise<unknown>
): Promise<Capture> {
  const page = await context.newPage();
  const seen: Defect[] = [];
  page.on('pageerror', error =>
    seen.push({ kind: 'page-error', detail: error.message.slice(0, 120) })
  );
  page.on('response', response => {
    const url = new URL(response.url());
    if (
      url.origin === origin &&
      response.status() >= 400 &&
      PAGE_FILES.has(response.request().resourceType())
    )
      seen.push({
        kind: 'failed-file',
        detail: `${response.status()} ${url.pathname.slice(-60)}`,
      });
  });
  const response = await page.goto(origin, {
    waitUntil: 'domcontentloaded',
    timeout: 60_000,
  });
  if (response?.status() !== 200)
    seen.push({ kind: 'http-error', detail: `${response?.status()}` });
  await settle(page);
  if (change) {
    await change(page);
    await page.waitForTimeout(300);
  }
  const defects = await readDefects(page);
  const shots = [await shoot(page), await shoot(page)] as const;
  const parts = await readParts(page);
  if (await isBlank(shots[0]))
    seen.push({ kind: 'blank', detail: 'one flat colour' });
  await page.close();
  return { defects: [...seen, ...defects], shots, parts };
}

async function readReceipt(): Promise<boolean> {
  // Playwright compiles this file to CommonJS, so an ES module loads this way.
  const { RECEIPT_PATH, receiptProblems, sourcesDigest } = await import(
    '../../../../scripts/homepage-baseline-approval.mjs'
  );
  const path = resolve(REPO_ROOT, RECEIPT_PATH);
  const inChange = existsSync(path) ? readFileSync(path, 'utf8') : null;
  const main = spawnSync('git', ['show', `${BASE_SHA}:${RECEIPT_PATH}`], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  if (inChange === null) return false;
  const receipt = JSON.parse(inChange);
  // The merge queue adds other changes, so there only the pull request's own
  // verdict can match the approved sources.
  const digest = HEAD_SHA
    ? sourcesDigest(REPO_ROOT, HEAD_SHA)
    : receipt.sourcesDigest;
  return isApproved({
    onMain: main.status === 0 ? main.stdout : null,
    inChange,
    problems: receiptProblems(receipt, digest),
  });
}

/**
 * Visits main twice. A slow background looks still for a moment but different
 * on the next visit, and only a second visit shows which parts those are.
 */
async function captureMain(
  context: BrowserContext,
  origin: string
): Promise<Capture> {
  const first = await capture(context, origin);
  const second = await capture(context, origin);
  const occasional = newDefects(first.defects, second.defects);
  return {
    defects: [...first.defects, ...occasional],
    shots: [first.shots[0], second.shots[0]],
  };
}

const originOf = (baseURL: string | undefined) =>
  new URL(baseURL ?? 'http://localhost:3230').origin;

test.describe('homepage picture check', () => {
  test.beforeAll(() => {
    expect(BEFORE_URL, 'PICTURE_CHECK_BEFORE_URL serves main').not.toBe('');
    expect(BASE_SHA, 'PICTURE_CHECK_BASE_SHA names main').not.toBe('');
  });

  for (const screen of SCREENS) {
    test(`homepage at ${screen.width}`, async ({
      browser,
      baseURL,
    }, testInfo) => {
      const origin = originOf(baseURL);
      const side = async (serveFrom: string, take: typeof captureMain) => {
        const context = await openContext(browser, origin, serveFrom, screen);
        const captured = await take(context, origin);
        await context.close();
        return captured;
      };
      const [main, change] = await Promise.all([
        side(BEFORE_URL, captureMain),
        side(origin, capture),
      ]);
      for (const [name, { shots }] of Object.entries({ main, change }))
        writeFileSync(
          testInfo.outputPath(`homepage-${screen.width}-${name}.png`),
          shots[0]
        );
      const verdict = await judge(main, change, await readReceipt());
      const message = verdictMessage(`${screen.width}px`, verdict);
      console.log(message);
      if (main.defects.length > 0)
        console.log(
          `  main already has: ${main.defects.map(({ kind, detail }) => `${kind} (${detail})`).join('; ')}`
        );
      if (verdict.changed > 0) {
        const map = await differenceMap(main.shots, change.shots);
        console.log(map);
        console.log(
          `  different: ${differentParts(map, change.parts).join(' | ')}`
        );
      }
      expect(verdict.kind, message).toBe('pass');
    });
  }
});

test.describe('homepage picture check proves itself', () => {
  const screen = { width: 1280, height: 800 } as const;
  const style = (css: string) => (page: Page) =>
    page.addStyleTag({ content: css });

  const cases: readonly {
    readonly name: string;
    readonly change?: (page: Page) => Promise<unknown>;
    readonly approved?: boolean;
    readonly expected: Verdict['kind'];
    readonly defect?: Defect['kind'];
  }[] = [
    { name: 'the same page', expected: 'pass' },
    {
      name: 'an approved new design',
      change: style(
        'html{filter:invert(1) hue-rotate(90deg)} h1{font-family:serif!important;letter-spacing:.04em!important}'
      ),
      approved: true,
      expected: 'pass',
    },
    {
      name: 'a new design nobody approved',
      change: style('html{filter:invert(1) hue-rotate(90deg)}'),
      expected: 'needs-ok',
    },
    {
      name: 'a missing button',
      change: page =>
        page.evaluate(selector => {
          for (const action of document.querySelectorAll(selector))
            action.remove();
        }, MAIN_ACTION),
      approved: true,
      expected: 'broken',
      defect: 'no-main-action',
    },
    {
      name: 'a button nobody can press',
      change: page =>
        page.evaluate(() => {
          const cover = document.createElement('div');
          cover.style.cssText = 'position:fixed;inset:0;z-index:2147483647';
          document.body.append(cover);
        }),
      expected: 'broken',
      defect: 'main-action-blocked',
    },
    {
      name: 'a page wider than the screen',
      change: page =>
        page.evaluate(() => {
          const wide = document.createElement('div');
          wide.style.cssText = 'width:200vw;height:1px';
          document.documentElement.style.overflowX = 'visible';
          document.body.style.overflowX = 'visible';
          document.body.append(wide);
        }),
      expected: 'broken',
      defect: 'sideways-scroll',
    },
    {
      name: 'a picture that does not load',
      change: page =>
        page.evaluate(async () => {
          const image = new Image();
          document.body.append(image);
          await new Promise(done => {
            image.onerror = done;
            image.src = '/img/picture-check-missing.png';
          });
        }),
      expected: 'broken',
      defect: 'broken-image',
    },
    {
      name: 'an empty page',
      change: style('body{display:none!important} html{background:#000}'),
      approved: true,
      expected: 'broken',
      defect: 'blank',
    },
  ];

  for (const { name, change, approved = false, expected, defect } of cases) {
    test(`${expected}: ${name}`, async ({ browser, baseURL }) => {
      const origin = originOf(baseURL);
      const context = await openContext(browser, origin, BEFORE_URL, screen);
      const main = await captureMain(context, origin);
      const changed = await capture(context, origin, change);
      await context.close();
      const verdict = await judge(main, changed, approved);
      console.log(verdictMessage(name, verdict));
      expect(verdict.kind, verdictMessage(name, verdict)).toBe(expected);
      if (defect && verdict.kind === 'broken')
        expect(verdict.defects.map(({ kind }) => kind)).toContain(defect);
    });
  }
});

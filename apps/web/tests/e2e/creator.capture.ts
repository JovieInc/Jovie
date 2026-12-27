import { mkdirSync, writeFileSync } from 'node:fs';
import { neon } from '@neondatabase/serverless';
import { type Page, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { DEFAULT_DEV_TEST_AUTH_EMAILS } from '@/lib/auth/dev-test-auth-identity';
import { assertSyntheticCaptureDatabase } from '../synthetic-capture-db';
import { creatorPath, disclosure } from './utils/creator-capture';
import { installElectronRuntime } from './utils/electron-titlebar-runtime';
import { seedHeavyCatalog } from './utils/heavy-catalog-fixture';

const ORIGIN = 'http://localhost:3100';
const OUT = 'test-results/creator-capture';
const TRIGGERS =
  ':is([role="tab"],button[aria-haspopup],button[aria-expanded],[role="button"][aria-haspopup],[data-testid="artist-profile-rail-toggle"],[data-shell-release-row],[data-testid^="task-list-row-meta-"] button[title],button[aria-label],button[data-state="closed"]):visible';
const OPEN =
  ':is([role="menu"],[role="listbox"],[role="dialog"],[data-testid="release-sidebar"],[data-testid="app-shell-right-rail"]):visible';

interface Entry {
  persona: string;
  path: string;
  via: string;
  file?: string;
  missed?: string;
}

async function capture(
  page: Page,
  persona: string,
  entries: Entry[],
  deadline: number
) {
  const queue = new Set<string>();
  const enqueue = (href: string) => {
    const path = creatorPath(href, ORIGIN);
    if (path) queue.add(path);
  };
  const links = async () => {
    for (const href of await page
      .locator('a[href]')
      .evaluateAll(nodes => nodes.map(a => (a as HTMLAnchorElement).href)))
      enqueue(href);
  };
  const photo = async (path: string, via: string) => {
    const file = persona + '-' + entries.length + '.png';
    if (creatorPath(page.url(), ORIGIN) !== path)
      throw new Error('Outside creator app');
    const bytes = await page.screenshot({
      animations: 'disabled',
      timeout: 5000,
    });
    if (creatorPath(page.url(), ORIGIN) !== path)
      throw new Error('Left creator screen');
    writeFileSync(OUT + '/' + file, bytes);
    entries.push({ persona, path, via, file });
    await links().catch(() =>
      entries.push({ persona, path, via: 'links', missed: 'unavailable' })
    );
  };

  await installElectronRuntime(page);
  // Only the explicit test-auth request and the fixture may write. Browser
  // traffic stays local, including subresources and client-side navigations.
  await page.context().route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (
      url.origin !== ORIGIN ||
      request.method() !== 'GET' ||
      (request.isNavigationRequest() && !creatorPath(url.href, url.origin)) ||
      /^\/api\/(dev|admin|ov|billing|stripe|cron)\//.test(url.pathname)
    )
      return route.abort();
    return route.continue();
  });
  for (const href of [
    ...Object.values(APP_ROUTES),
    '/app?view=done',
    '/app/library?view=releases',
  ]) {
    enqueue(href);
  }
  for (const path of queue) {
    const miss = (via: string, missed: string) =>
      entries.push({ persona, path, via, missed });
    if (Date.now() > deadline) {
      miss('page', 'time budget');
      continue;
    }
    try {
      const response = await page.goto(path, { waitUntil: 'domcontentloaded' });
      if (!response?.ok()) {
        miss('page', 'HTTP ' + response?.status());
        continue;
      }
      await page
        .locator('[data-app-shell-frame="true"]')
        .first()
        .waitFor({ timeout: 8000 });
      await page
        .waitForLoadState('networkidle', { timeout: 3000 })
        .catch(() => undefined);
      const current = creatorPath(page.url(), ORIGIN);
      if (current !== path) {
        if (current) queue.add(current);
        miss(
          'page',
          current ? 'redirect to ' + current : 'outside creator app'
        );
        continue;
      }
      await photo(path, 'page');
      const seen = new Set<string>();
      // Re-scan after disclosure so newly mounted tabs and menu/dialog
      // triggers are reachable. A handle cannot retarget a different button
      // if React changes the order between inspection and click.
      const walk = async (depth: number): Promise<void> => {
        const scope =
          depth === 0
            ? page
            : page.locator(OPEN + ', [role="tabpanel"]:visible');
        for (const control of await scope.locator(TRIGGERS).elementHandles()) {
          const via = await control.evaluate(disclosure);
          if (!via || seen.has(via) || !(await control.isVisible())) continue;
          seen.add(via);
          if (Date.now() > deadline) {
            miss(via, 'time budget');
            continue;
          }
          try {
            const before = await page.locator(OPEN).count();
            await control.click({ timeout: 1500 });
            await page
              .waitForFunction(
                ({ node, selector, count }) =>
                  node.matches(
                    '[aria-selected="true"],[aria-expanded="true"],[data-state="open"]'
                  ) ||
                  [...document.querySelectorAll(selector)].filter(
                    el => el.getClientRects().length
                  ).length > count,
                {
                  node: control,
                  selector: OPEN.replace(':visible', ''),
                  count: before,
                },
                { timeout: 1500 }
              )
              .catch(() => undefined);
            const next = creatorPath(page.url(), ORIGIN);
            if (next !== path) {
              if (next) queue.add(next);
              else miss(via, 'outside creator app');
              await page.goto(path, { waitUntil: 'domcontentloaded' });
              await page
                .locator('[data-app-shell-frame="true"]')
                .first()
                .waitFor({ timeout: 8000 });
              return walk(0);
            }
            if (
              (await page.locator(OPEN).count()) > before ||
              (await control.evaluate(node =>
                node.matches(
                  '[aria-selected="true"],[aria-expanded="true"],[data-state="open"]'
                )
              ))
            ) {
              await photo(path, via);
              if (depth === 0) await walk(depth + 1);
            } else miss(via, 'did not open');
          } catch {
            miss(via, 'control unavailable');
          } finally {
            await page.keyboard.press('Escape');
          }
        }
      };
      await walk(0);
    } catch {
      miss('page', 'could not load signed-in shell or capture');
    }
  }
}

test('capture signed-in creator screens', async ({ browser, baseURL }) => {
  if (baseURL !== ORIGIN || !process.env.DATABASE_URL)
    throw new Error('Local synthetic capture required');
  const sql = neon(process.env.DATABASE_URL);
  await assertSyntheticCaptureDatabase(text => sql.query(text));
  mkdirSync(OUT, { recursive: true });
  const entries: Entry[] = [];
  for (const persona of ['creator-heavy', 'creator']) {
    const page = await browser.newPage();
    try {
      const response = await page.request.get(
        '/api/dev/test-auth/enter?persona=' +
          persona +
          '&redirect=/app&session=better-auth',
        { maxRedirects: 0, timeout: 60000 }
      );
      if (response.status() !== 303)
        throw new Error('Creator sign-in failed: ' + response.status());
      if (persona === 'creator-heavy') {
        await seedHeavyCatalog();
      } else {
        // Test auth starts creator in onboarding and gives every persona a
        // sample single. Keep this fixture private with an empty catalog.
        const profiles = await sql`UPDATE creator_profiles
          SET onboarding_completed_at = now(), owner_publication_choice = false
          WHERE id = (SELECT active_profile_id FROM users WHERE email = ${DEFAULT_DEV_TEST_AUTH_EMAILS.creator})
          RETURNING id`;
        if (profiles.length !== 1)
          throw new Error('Missing empty creator fixture');
        await sql`DELETE FROM discog_releases WHERE creator_profile_id = ${profiles[0].id}
          AND slug = 'browse-test-single'`;
      }
      await capture(page, persona, entries, Date.now() + 8 * 60_000);
    } finally {
      await page.context().close();
      writeFileSync(OUT + '/crawl.json', JSON.stringify(entries, null, 2));
    }
  }
});

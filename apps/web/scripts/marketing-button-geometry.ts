// @queue-drift-baseline {"baseline":"apps/web/scripts/marketing-button-geometry.baseline.json","semantic":"exact-match","reason":"Not migrated: PRs must remove every fixed button in the same change so its previous dimensions cannot silently return. The PR base also forbids additions."}
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { chromium, type Page } from '@playwright/test';
import { getMarketingExactPublicRouteTargets } from '../data/marketing/routeManifest';

const file = 'scripts/marketing-button-geometry.baseline.json';
const origin = process.env.BASE_URL ?? 'http://localhost:3230';
const widths = [390, 1440];
const targets = getMarketingExactPublicRouteTargets();
const violations: string[] = [];
const failures: string[] = [];

async function inspect(page: Page, route: string, width: number) {
  const header = page.locator('header.marketing-glass-header');
  await header.waitFor({ state: 'visible' });
  await page.evaluate(() => document.fonts.ready);
  const mobile = width === 390;
  if (mobile) {
    if ((await header.locator('a:visible').count()) !== 1)
      throw new Error('Phone bar must show only the logo and menu');
    // Wait for the dock observer to hydrate before clicking the server-rendered toggle.
    await page.evaluate(() => window.scrollTo(0, 160));
    await header.locator('xpath=self::*[@data-scrolled="true"]').waitFor();
    await page.evaluate(() => window.scrollTo(0, 0));
    await header.locator('xpath=self::*[not(@data-scrolled)]').waitFor();
    await header.getByRole('button', { name: 'Open menu' }).click();
  }
  const scope = mobile
    ? page.locator('[role=dialog][aria-label="Mobile Navigation"]')
    : header;
  const actions = scope.locator('[data-size=marketing-header]:visible');
  await actions.first().waitFor();
  if ((await actions.count()) !== 2) throw new Error('Missing header actions');
  const headerMetrics = await actions.evaluateAll(elements =>
    elements.map(e => {
      const r = e.getBoundingClientRect(),
        c = getComputedStyle(e);
      return [
        r.height,
        c.paddingLeft,
        c.paddingRight,
        c.fontSize,
        c.fontWeight,
        c.lineHeight,
        c.borderRadius,
        e.parentElement?.offsetHeight,
        r.left,
        r.right,
        r.y,
      ];
    })
  );
  for (const row of headerMetrics) {
    if (
      row[0] !== 28 ||
      row[1] !== '12px' ||
      row[2] !== '12px' ||
      row[3] !== '13px' ||
      row[4] !== '510' ||
      row[7] !== 32
    ) {
      const problem = JSON.stringify([
        route,
        width,
        'header',
        headerMetrics.indexOf(row),
        ...row.slice(0, 8),
      ]);
      violations.push(problem);
      console.log('Measured exception', problem);
    }
  }
  const [login, claim] = headerMetrics;
  if (
    !login ||
    !claim ||
    login[5] !== claim[5] ||
    login[6] !== claim[6] ||
    Number(claim[8]) - Number(login[9]) !== 8 ||
    login[10] !== claim[10]
  ) {
    const problem = JSON.stringify([
      route,
      width,
      'header alignment',
      login?.[5],
      claim?.[5],
      login?.[6],
      claim?.[6],
      Number(claim?.[8]) - Number(login?.[9]),
      Number(login?.[10]) - Number(claim?.[10]),
    ]);
    violations.push(problem);
    console.log('Measured exception', problem);
  }
  if (mobile) {
    await page.keyboard.press('Escape');
    await scope.waitFor({ state: 'hidden' });
  }
  const pageMetrics = await page.evaluate(() =>
    Array.from(
      document.querySelectorAll<HTMLElement>(
        'main :is(button,a,[role=button],input[type=submit]),footer :is(button,a,[role=button],input[type=submit]),[data-testid=marketing-section-capture] button'
      )
    ).flatMap(e => {
      const r = e.getBoundingClientRect(),
        c = getComputedStyle(e);
      if (
        !r.width ||
        !r.height ||
        c.visibility === 'hidden' ||
        e.closest('[inert],[aria-hidden=true]')
      )
        return [];
      const label =
        e.innerText.trim().replace(/\s+/g, ' ') ||
        e.getAttribute('aria-label') ||
        e.getAttribute('value') ||
        '';
      const size = e.dataset.size;
      if (
        e.tagName === 'A' &&
        !size &&
        !e.matches(
          '[role=button],[data-primary-action],.home-claim,.public-action-primary,.public-action-secondary'
        ) &&
        c.backgroundColor === 'rgba(0, 0, 0, 0)' &&
        !Number.parseFloat(c.borderTopWidth)
      )
        return [];
      // Product chrome uses separate icon-button sizes and has no text padding.
      if (!e.innerText.trim() && size?.startsWith('icon')) return [];
      return [
        {
          label,
          height: r.height,
          left: c.paddingLeft,
          right: c.paddingRight,
          font: c.fontSize,
          size,
        },
      ];
    })
  );
  for (const row of pageMetrics) {
    if (
      row.height !== 32 ||
      row.left !== '16px' ||
      row.right !== '16px' ||
      row.font !== '13px' ||
      row.size !== 'marketing-page'
    ) {
      const problem = JSON.stringify([
        route,
        width,
        route === '/product/release-scheduling' &&
        /^[A-Z][a-z]{2} \d{1,2}, \d{4}$/.test(row.label)
          ? 'Preview date'
          : row.label,
        row.height,
        row.left,
        row.right,
        row.font,
        row.size,
      ]);
      violations.push(problem);
      console.log('Measured exception', problem);
    }
  }
  console.log('Measured', route, width, pageMetrics.length);
}

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  });
  try {
    for (const target of targets) {
      const page = await browser.newPage({
        reducedMotion: 'reduce',
        viewport: { width: 390, height: 900 },
      });
      try {
        await page.route('**/*', r =>
          new URL(r.request().url()).origin === origin
            ? r.continue()
            : r.abort()
        );
        const response = await page.goto(origin + target.fixturePath, {
          waitUntil: 'domcontentloaded',
          timeout: 120000,
        });
        if (
          response?.status() !== 200 ||
          new URL(page.url()).pathname !== target.expectedPath
        )
          throw new Error('Unexpected response ' + page.url());
        // The two waitlist aliases land in auth, outside the marketing shell.
        if (target.expectedPath === '/start') continue;
        for (const width of widths) {
          await page.setViewportSize({ width, height: 900 });
          await inspect(page, target.url, width);
        }
      } catch (error) {
        failures.push(target.url + ' ' + String(error));
        console.error(target.url, String(error));
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
  const baseline: unknown[] = JSON.parse(readFileSync(file, 'utf8'));
  const allowed = baseline.map(row => JSON.stringify(row));
  if (process.env.CI || process.env.BUTTON_BASE) {
    const base = process.env.BUTTON_BASE;
    if (!base) throw new Error('Missing PR base');
    const path = 'apps/web/' + file;
    const exists = execFileSync(
      'git',
      ['ls-tree', '--full-tree', base, '--', path],
      { encoding: 'utf8' }
    ).trim();
    // Only the introducing PR lacks a parent file. Pin that initial inventory.
    if (
      !exists &&
      createHash('sha256').update(JSON.stringify(baseline)).digest('hex') !==
        '09eb8846b505a3cd867381f7ebf58910a7f6ac773db1a2ba92fe365d39274d3d'
    )
      throw new Error('Unexpected initial baseline');
    const priorRows: unknown[] = exists
      ? JSON.parse(
          execFileSync('git', ['show', base + ':' + path], { encoding: 'utf8' })
        )
      : baseline;
    const previous = priorRows.map(row => JSON.stringify(row));
    for (const entry of allowed) {
      const i = previous.indexOf(entry);
      if (i < 0) failures.push('Baseline grew ' + entry);
      else previous.splice(i, 1);
    }
  }
  for (const entry of violations) {
    const i = allowed.indexOf(entry);
    if (i < 0) failures.push('New violation ' + entry);
    else allowed.splice(i, 1);
  }
  for (const entry of allowed) failures.push('Remove fixed exception ' + entry);
  if (failures.length) throw new Error(failures.join('\n'));
}
main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

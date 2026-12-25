// @queue-drift-baseline {"baseline":"apps/web/tests/e2e/content-geometry.baseline.json","semantic":"shrink-only","id":"content-geometry","check":"pnpm --filter @jovie/web exec playwright test storybook-elevation.spec.ts --config=playwright.config.storybook.ts -g 'worst-case content' --workers=2"}
import { expect, type Page, test } from '@playwright/test';
import { contentFixture } from '@/lib/agent-os/design-taste-jury/content-fixture';
import { CONTENT_STATES } from '@/lib/agent-os/design-taste-jury/types';
import baseline from './content-geometry.baseline.json';
import { contentGeometry } from './utils/content-geometry';
import { installLayoutShiftObserver } from './utils/route-dom-layout-shift';

const accepted: Record<string, string[]> = baseline;

function newFindings(findings: string[], baselinePaths: string[] = []) {
  const known = new Set(baselinePaths);
  return findings.filter(finding => !known.has(finding));
}

async function check(page: Page, id: string) {
  const findings = await contentGeometry(page);
  const added = newFindings(
    findings,
    process.env.CONTENT_PAYDOWN === '1' ? [] : accepted[id]
  );
  expect.soft(added, id).toEqual([]);
}

test.describe('worst-case content', () => {
  test.use({ colorScheme: 'dark' });
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installLayoutShiftObserver(page);
    await page.addInitScript(() =>
      localStorage.setItem('jovie-theme-storybook', 'dark')
    );
  });

  test('detects broken text, chips and collisions on repeated renders', async ({
    page,
  }) => {
    const { artist, followers } = contentFixture('max');
    for (const good of [false, true, false, true]) {
      await page.goto('about:blank');
      await page.setContent(`<div style="width:100px;overflow:hidden;white-space:nowrap" ${good ? `title="${artist}"` : ''}>${artist}</div>
        <div style="width:${good ? 120 : 24}px">${followers}</div>
        <div style="margin-top:${good ? 0 : -10}px">Next</div>`);
      const findings = await contentGeometry(page);
      const kinds = findings.map(f => f.split(':')[0]);
      const known = ['clip:root/div:0'];
      expect(newFindings(findings, known)).toEqual(
        good ? [] : ['overflow:root/div:1', 'overlap:root/div:2']
      );
      expect(newFindings(findings, ['clip:root/div:3'])).toEqual(findings);
      expect(kinds).toEqual(good ? [] : ['clip', 'overflow', 'overlap']);
    }
  });

  test('distinguishes scrollable text, full descriptions and escaped boxes', async ({
    page,
  }) => {
    await page.goto('about:blank');
    await page.setContent(`<div style="width:20px;overflow:auto">1234567890</div>
      <div style="width:20px;overflow:hidden" aria-describedby="tip">1234567890</div>
      <div role="tooltip" id="tip">1234567890</div>
      <div style="width:10px"><div style="width:110vw;height:20px"></div></div>`);
    expect((await contentGeometry(page)).map(f => f.split(':')[0])).toEqual([
      'container',
      'viewport',
    ]);
  });

  test('reports a late layout shift', async ({ page }) => {
    await page.goto('about:blank');
    await page.setContent(
      '<div style="height:50vh;background:black">Cover</div>'
    );
    await page.evaluate(
      () =>
        new Promise<void>(resolve =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              document.body.style.paddingTop = '40vh';
              resolve();
            })
          )
        )
    );
    expect(await contentGeometry(page)).toContain('layout-shift');
  });

  for (const width of [390, 1440]) {
    for (const surface of ['onboarding', 'checkout', 'releases', 'profile']) {
      test(`${surface} at ${width}`, async ({ page }, info) => {
        await page.setViewportSize({ width, height: 900 });
        for (const state of [...CONTENT_STATES, 'empty'] as const) {
          const id = `${surface}-${width}-${state}`;
          await page.goto(
            `/iframe.html?id=design-system-content-stress--matrix&viewMode=story&args=surface:${surface};state:${state}`
          );
          const root = page.locator(
            `[data-surface="${surface}"][data-content-state="${state}"]`
          );
          await expect(root).toBeAttached();
          if (surface === 'checkout') {
            await expect(
              root.getByTestId('upgrade-profile-preview')
            ).toBeVisible();
          }
          if (surface === 'releases')
            await expect(root.locator('ul > li')).toHaveCount(
              contentFixture(state).releases.length
            );
          await check(page, id);
          await info.attach(id, {
            body: await page.screenshot(),
            contentType: 'image/png',
          });
        }
      });
    }
  }

  for (const state of CONTENT_STATES) {
    for (const group of [0, 1, 2, 3, 4, 5]) {
      test(`shared components: ${state} group ${group}`, async ({
        page,
        request,
      }) => {
        await page.setViewportSize({ width: 390, height: 900 });
        const response = await request.get('/index.json');
        expect(response.ok()).toBeTruthy();
        const {
          entries,
        }: {
          entries: Record<
            string,
            {
              type: string;
              id: string;
              title: string;
              importPath: string;
              name: string;
            }
          >;
        } = await response.json();
        const stories = new Map<string, string>();
        for (const story of Object.values(entries)) {
          if (
            story.type !== 'story' ||
            !story.importPath.includes('packages/ui/')
          )
            continue;
          if (!stories.has(story.title) || story.name === 'Default')
            stories.set(story.title, story.id);
        }
        expect(stories.size).toBeGreaterThanOrEqual(59);
        for (const [index, id] of [...stories.values()].sort().entries()) {
          if (index % 6 !== group) continue;
          await test.step(id, async () => {
            await page.goto(
              `/iframe.html?id=${id}&viewMode=story&content=${state}`
            );
            await expect(
              page
                .locator(
                  '#storybook-root > :not(style), [role="alertdialog"], [role="dialog"]'
                )
                .first(),
              id
            ).toBeAttached();
            await check(page, `${id}-${state}`);
          });
        }
      });
    }
  }
});

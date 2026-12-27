import { expect, test } from '@playwright/test';
import { SCREENSHOT_VIEWPORTS } from '@/lib/screenshots/registry';
import { type Box, measureClaimBar } from './utils/homepage-claim-bar';
import { measureStageCollisions } from './utils/homepage-stage-collisions';

// The two catalog sizes plus the widths the 2026-11-29 outside audit checked.
const HOMEPAGE_VIEWPORTS = [
  ['desktop', SCREENSHOT_VIEWPORTS.desktop],
  ['laptop', { width: 1126, height: 749 }],
  ['mobile', SCREENSHOT_VIEWPORTS.mobile],
  ['narrow', { width: 320, height: 740 }],
] as const;

for (const [name, size] of HOMEPAGE_VIEWPORTS) {
  test(`homepage stages clear the copy: ${name}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(size);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const response = await page.goto('/', { waitUntil: 'domcontentloaded' });
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // Scroll once through the page so lazy captures load at their real size.
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += innerHeight / 2) {
        scrollTo(0, y);
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
      scrollTo(0, 0);
    });
    const report = await measureStageCollisions(page);
    await testInfo.attach('homepage-stage-collisions', {
      body: JSON.stringify(report, null, 2),
      contentType: 'application/json',
    });
    expect(report.stages, 'stages measured').toBeGreaterThanOrEqual(3);
    expect(report.collisions, `stage over copy at ${name}`).toEqual([]);
    expect(report.clipped, `clipped headline at ${name}`).toEqual([]);
  });
}

test('stage check flags an image over copy (fixture)', async ({ page }) => {
  await page.setContent(`
    <main><section data-pen-section="fixture" style="position:relative">
      <p style="width:300px;font:16px/20px sans-serif">Copy beside a stage</p>
      <div data-dom-certification="ignore" style="position:absolute;top:0;left:100px">
        <img alt="" style="display:block;width:80px;height:40px;background:#888">
      </div>
      <h2 style="width:80px;white-space:nowrap;font:32px sans-serif">Headline too wide</h2>
    </section></main>
  `);
  const report = await measureStageCollisions(page);
  expect(report.collisions.map(item => item.text)).toEqual([
    'Copy beside a stage',
  ]);
  expect(report.clipped.map(item => item.text)).toEqual(['Headline too wide']);
});

// Homepage claim bar (Tim, 2026-11-29: "hows this make it to the homeapge on
// staging"): a hidden field's full-width wrapper took half the pill as empty
// space and every DOM and screenshot gate passed. The pill's visible content
// must fill its inner box, every child box must hold something visible, and
// the field and the action share one height.
test('claim bar geometry rejects an empty child box (fixture)', async ({
  page,
}) => {
  await page.setContent(`
    <form data-testid="homepage-claim-entry" style="display:flex;gap:8px;width:460px;padding:6px">
      <div style="flex:1"><input type="hidden" name="starter_prompt"></div>
      <div style="flex:1"><input name="handle" style="width:100%;height:40px"></div>
      <button type="submit" style="height:36px">Claim</button>
    </form>
  `);
  const bar = await measureClaimBar(page);
  expect(bar.children.some(child => !child.holdsContent)).toBe(true);
  expect(Math.abs((bar.field?.height ?? 0) - (bar.action?.height ?? 0))).toBe(
    4
  );
});

for (const [name, size] of [
  ['desktop', SCREENSHOT_VIEWPORTS.desktop],
  ['mobile', SCREENSHOT_VIEWPORTS.mobile],
] as const) {
  test(`homepage claim bar geometry: ${name}`, async ({ page }, testInfo) => {
    await page.setViewportSize(size);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const response = await page.goto('/', { waitUntil: 'domcontentloaded' });
    expect(response?.status()).toBe(200);
    const form = page.getByTestId('homepage-claim-entry');
    // The claim close is the homepage's last chapter (homepage.spec.ts).
    await expect(form).toHaveCount(1);
    await form.scrollIntoViewIfNeeded();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const bar = await measureClaimBar(page);

    expect(bar.field, 'handle field').not.toBeNull();
    expect(bar.action, 'claim action').not.toBeNull();
    expect(
      bar.children.filter(child => !child.holdsContent),
      'no empty boxes inside the claim bar'
    ).toEqual([]);

    const inner = {
      left: bar.form.x + bar.padding.left,
      right: bar.form.x + bar.form.width - bar.padding.right,
    };
    const left = Math.min(...bar.children.map(child => child.box.x));
    const right = Math.max(
      ...bar.children.map(child => child.box.x + child.box.width)
    );
    expect(
      Math.abs(left - inner.left),
      'content starts at the pill edge'
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(right - inner.right),
      'content ends at the pill edge'
    ).toBeLessThanOrEqual(1);

    const field = bar.field as Box;
    const action = bar.action as Box;
    expect(
      Math.abs(field.height - action.height),
      'field and action share one height'
    ).toBeLessThanOrEqual(1);
    if (name === 'desktop') {
      expect(
        Math.abs(field.y + field.height / 2 - (action.y + action.height / 2)),
        'field and action sit on one row'
      ).toBeLessThanOrEqual(1);
    } else {
      expect(
        Math.abs(action.width - (inner.right - inner.left)),
        'the action spans the pill on a phone'
      ).toBeLessThanOrEqual(1);
    }
    await testInfo.attach('claim-bar', {
      body: await form.screenshot(),
      contentType: 'image/png',
    });
  });
}

for (const route of [
  '/billing/youtube-thumbnails',
  '/billing/youtube-thumbnails/success',
  '/onboarding/checkout',
  '/waitlist',
]) {
  test(`billing route remains renderable: ${route}`, async ({
    page,
  }, testInfo) => {
    const response = await page.goto(route, { waitUntil: 'domcontentloaded' });
    expect(response?.status()).toBeLessThan(500);
    await expect(page.locator('body')).toBeVisible();
    await testInfo.attach('route', {
      body: await page.screenshot(),
      contentType: 'image/png',
    });
  });
}

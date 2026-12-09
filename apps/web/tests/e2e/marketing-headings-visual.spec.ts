import { expect, type Locator, test } from '@playwright/test';
import { SCREENSHOT_VIEWPORTS } from '@/lib/screenshots/registry';
import {
  HOMEPAGE_LINE_LIMITS,
  measureLineLimits,
  overLimit,
} from './utils/heading-line-limits';
import { type Box, measureClaimBar } from './utils/homepage-claim-bar';
import { measureStageCollisions } from './utils/homepage-stage-collisions';
import { inspectRouteDom } from './utils/route-dom-detector';

async function measureHeading(heading: Locator) {
  return heading.evaluate(element => {
    const style = getComputedStyle(element);
    const lineHeight = Number.parseFloat(style.lineHeight);
    // The shared H1 contract reserves padding for descenders outside line boxes.
    const blockInsets = [
      style.paddingTop,
      style.paddingBottom,
      style.borderTopWidth,
      style.borderBottomWidth,
    ].reduce((total, value) => total + Number.parseFloat(value), 0);
    const paintedHeight = element.getBoundingClientRect().height;
    const previousStyle = element.getAttribute('style');
    let fullHeight: number;
    try {
      for (const [property, value] of [
        ['-webkit-line-clamp', 'unset'],
        ['max-block-size', 'none'],
        ['max-height', 'none'],
        // Reserved layout height is not part of the natural text height.
        ['min-block-size', '0'],
        ['min-height', '0'],
      ] as const) {
        element.style.setProperty(property, value, 'important');
      }
      fullHeight = element.getBoundingClientRect().height;
    } finally {
      if (previousStyle === null) element.removeAttribute('style');
      else element.setAttribute('style', previousStyle);
    }
    return {
      contentHeight: fullHeight - blockInsets,
      fullHeight,
      lineHeight,
      paintedHeight,
    };
  });
}

for (const lines of [2, 3]) {
  test(`heading measurement distinguishes ${lines} lines from descender padding`, async ({
    page,
  }) => {
    await page.setContent(`
      <h1 style="box-sizing:border-box;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;max-height:51px;min-height:${lines === 2 ? 70 : 0}px;margin:0;font-size:20px;line-height:20px;padding-bottom:7px;border:2px solid">
        ${Array.from({ length: lines }, () => 'Heading').join('<br>')}
      </h1>
    `);
    const heading = page.getByRole('heading', { level: 1 });
    const originalStyle = await heading.getAttribute('style');
    const geometry = await measureHeading(heading);
    expect(geometry.contentHeight).toBeCloseTo(geometry.lineHeight * lines);
    expect(geometry.contentHeight > geometry.lineHeight * 2 + 1).toBe(
      lines === 3
    );
    expect(geometry.fullHeight - geometry.paintedHeight > 1).toBe(lines === 3);
    await expect(heading).toHaveAttribute('style', originalStyle ?? '');
  });
}

// JOV-7772: baseline allowances cannot certify the hero contract. Check both
// complete text and two natural lines so removing a clamp cannot hide a failure.
for (const route of [
  '/about',
  '/profile-personalization',
  '/artist-notifications',
  '/download',
  '/launch',
  '/voice',
  '/youtube-thumbnails',
]) {
  const viewports = [
    { name: 'desktop', size: SCREENSHOT_VIEWPORTS.desktop },
    { name: 'mobile', size: SCREENSHOT_VIEWPORTS.mobile },
    // At lg the download hero splits into columns before the xl type fits.
    ...(route === '/download'
      ? [{ name: 'split-desktop', size: { width: 1024, height: 900 } }]
      : []),
  ];
  for (const viewport of viewports) {
    test(`marketing H1 contract: ${route} ${viewport.name}`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize(viewport.size);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const response = await page.goto(route, {
        waitUntil: 'domcontentloaded',
      });
      expect(response?.status()).toBe(200);
      const heading = page.getByRole('heading', { level: 1 });
      await expect(heading).toHaveCount(1);
      await expect(heading).toBeVisible();
      await page.evaluate(() => document.fonts.ready);

      const geometry = await measureHeading(heading);
      expect(geometry.lineHeight).toBeGreaterThan(0);
      expect(
        geometry.contentHeight,
        'Complete authored H1 must fit in two natural lines'
      ).toBeLessThanOrEqual(geometry.lineHeight * 2 + 1);
      expect(
        geometry.fullHeight - geometry.paintedHeight,
        'H1 must not hide any authored lines'
      ).toBeLessThanOrEqual(1);
      const snapshot = await inspectRouteDom(page, { surface: 'marketing' });
      expect(
        snapshot.findings.filter(finding => finding.kind === 'clipped-heading')
      ).toEqual([]);
      await testInfo.attach('hero', {
        body: await page.screenshot(),
        contentType: 'image/png',
      });
    });
  }
}

// Homepage line limits (Tim, 2026-11-29): H1 and H2 two lines, H3 three,
// eyebrows one, measured on rendered line boxes at desktop and mobile.
test('line limits count rendered lines, not characters', async ({ page }) => {
  await page.setContent(`
    <main style="font:20px/24px sans-serif">
      <h1 style="width:120px">One two three four five six seven eight nine ten</h1>
      <h2 style="width:600px">Short heading<br>on two lines</h2>
      <h3 style="width:60px">One two three four five six seven</h3>
      <span data-eyebrow style="display:block;width:40px">chapter label wraps</span>
      <h2 style="position:absolute;width:1px;height:1px;overflow:hidden">Visually hidden heading text here</h2>
    </main>
  `);
  const measured = await measureLineLimits(page);
  expect(measured.map(item => item.role)).toEqual([
    'h1',
    'h2',
    'h3',
    'eyebrow',
  ]);
  expect(measured[1].lines).toBe(2);
  expect(overLimit(measured).map(item => item.role)).toEqual([
    'h1',
    'h3',
    'eyebrow',
  ]);
});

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

for (const [name, size] of HOMEPAGE_VIEWPORTS) {
  test(`homepage line limits: ${name}`, async ({ page }, testInfo) => {
    await page.setViewportSize(size);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const response = await page.goto('/', { waitUntil: 'domcontentloaded' });
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const measured = await measureLineLimits(page);
    for (const role of ['h1', 'h2', 'h3'] as const) {
      expect(
        measured.some(item => item.role === role),
        `homepage renders an ${role}`
      ).toBe(true);
    }
    expect(
      overLimit(measured),
      `over ${JSON.stringify(HOMEPAGE_LINE_LIMITS)} at ${name}`
    ).toEqual([]);
    await testInfo.attach('homepage-line-limits', {
      body: JSON.stringify(measured, null, 2),
      contentType: 'application/json',
    });
  });
}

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

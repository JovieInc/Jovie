import { expect, type Page, test } from '@playwright/test';

/**
 * TIM-92 — rendered proof for the public playlist "Open in Spotify" action.
 *
 * The trusted literal guard (`tests/unit/app/public-playlists-cta-style-guard.test.ts`)
 * proves a class string exists. This spec proves what that string paints: the
 * computed surface in both themes, the glyph-only brand hue, the pill geometry,
 * the hover treatment, visible keyboard focus, and genuine link activation —
 * all against the real owner component in Chromium.
 *
 * Colours are compared in browser-native sRGB bytes, never as serialized
 * strings: Chromium serializes the shipped dark hover as `oklab(… / 0.9)`,
 * so string equality against a resolved `rgb()` token would reject valid
 * shipped behaviour.
 */

const STORY =
  '/iframe.html?id=organisms-playlistdetailcontent-cta-parity--spotify-open-action&viewMode=story';
const SPOTIFY_PLAYLIST_ID = '37i9dQZF1DXcBWIGoYBM5M';
const SPOTIFY_URL = `https://open.spotify.com/playlist/${SPOTIFY_PLAYLIST_ID}`;
const CTA = 'a[href^="https://open.spotify.com/playlist/"]';

type Rgba = {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
};

type Paint = {
  readonly background: Rgba;
  readonly color: Rgba;
  readonly opacity: string;
  readonly borderRadius: string;
  readonly boxShadow: string;
  readonly outlineStyle: string;
  readonly outlineWidth: string;
  readonly outlineColor: Rgba;
  readonly width: number;
  readonly height: number;
};

/** sRGB bytes for any CSS colour Chromium can paint, including oklab/color(). */
async function sampleSrgb(page: Page, color: string): Promise<Rgba> {
  return page.evaluate(value => {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = value;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return { r, g, b, a };
  }, color);
}

/** Effective paint of `over` composited onto an opaque `under`. */
function composite(over: Rgba, under: Rgba): Rgba {
  const alpha = over.a / 255;
  return {
    r: Math.round(over.r * alpha + under.r * (1 - alpha)),
    g: Math.round(over.g * alpha + under.g * (1 - alpha)),
    b: Math.round(over.b * alpha + under.b * (1 - alpha)),
    a: 255,
  };
}

async function resolveToken(page: Page, token: string): Promise<Rgba> {
  const color = await page.evaluate(name => {
    const probe = document.createElement('div');
    probe.style.background = `var(${name})`;
    document.body.appendChild(probe);
    const value = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return value;
  }, token);
  return sampleSrgb(page, color);
}

async function paintOf(page: Page, selector: string): Promise<Paint> {
  const raw = await page.evaluate(sel => {
    const el = document.querySelector(sel);
    if (!el) throw new Error(`missing ${sel}`);
    const style = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    return {
      backgroundColor: style.backgroundColor,
      color: style.color,
      opacity: style.opacity,
      borderRadius: style.borderRadius,
      boxShadow: style.boxShadow,
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      outlineColor: style.outlineColor,
      width: box.width,
      height: box.height,
    };
  }, selector);

  return {
    background: await sampleSrgb(page, raw.backgroundColor),
    color: await sampleSrgb(page, raw.color),
    opacity: raw.opacity,
    borderRadius: raw.borderRadius,
    boxShadow: raw.boxShadow,
    outlineStyle: raw.outlineStyle,
    outlineWidth: raw.outlineWidth,
    outlineColor: await sampleSrgb(page, raw.outlineColor),
    width: raw.width,
    height: raw.height,
  };
}

async function canvasColor(page: Page): Promise<Rgba> {
  const color = await page.evaluate(() => {
    const style = getComputedStyle(document.body);
    return style.backgroundColor;
  });
  return sampleSrgb(page, color);
}

async function openStory(page: Page, theme: 'light' | 'dark') {
  await page.setViewportSize({ width: 900, height: 1200 });
  await page.addInitScript(value => {
    localStorage.setItem('jovie-theme-storybook', value);
  }, theme);
  await page.goto(STORY);
  const cta = page.locator(CTA);
  await expect(cta).toBeVisible();
  await page
    .locator('style[data-jovie-storybook-fixtures]')
    .evaluateAll(nodes => nodes.forEach(node => node.remove()));
  await page.evaluate(() => document.fonts.ready);
  return cta;
}

/** Real pointer hover at the control's centre, not a synthetic event. */
async function pointerHover(page: Page, selector: string) {
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error('no box for pointer hover');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect
    .poll(
      () =>
        page.evaluate(
          sel => document.querySelector(sel)?.matches(':hover') ?? false,
          selector
        ),
      { timeout: 5_000 }
    )
    .toBe(true);
}

for (const theme of ['light', 'dark'] as const) {
  test(`paints the neutral pill with a glyph-only brand hue [${theme}]`, async ({
    page,
  }) => {
    await openStory(page, theme);

    const surface = await resolveToken(page, '--color-bg-surface-1');
    const brand = await resolveToken(page, '--color-brand-spotify');
    expect(surface.a).toBe(255);
    expect(brand.a).toBe(255);

    const cta = await paintOf(page, CTA);
    const glyph = await paintOf(page, `${CTA} svg`);

    // Surface: the pill paints the neutral surface token at full opacity.
    expect(cta.background.a).toBe(255);
    expect(cta.background).toEqual(surface);

    // Hue: never the provider colour on the surface or the label.
    expect(cta.background).not.toEqual(brand);
    expect(cta.color).not.toEqual(brand);

    // Glyph: the provider hue lives on the icon only.
    expect(glyph.color).toEqual(brand);

    // Pill geometry: full radius, touch height, real width.
    expect(parseFloat(cta.borderRadius)).toBeGreaterThanOrEqual(cta.height / 2);
    expect(cta.height).toBeGreaterThanOrEqual(44);
    expect(cta.height).toBeLessThanOrEqual(64);
    expect(cta.width).toBeGreaterThan(0);
  });

  test(`keeps the hover treatment token-driven [${theme}]`, async ({
    page,
  }) => {
    await openStory(page, theme);
    const surface = await resolveToken(page, '--color-bg-surface-1');
    const brand = await resolveToken(page, '--color-brand-spotify');
    const canvas = await canvasColor(page);

    const before = await paintOf(page, CTA);
    expect(before.opacity).toBe('1');
    expect(before.background).toEqual(surface);

    await pointerHover(page, CTA);

    // Shipped behaviour differs by theme and both outcomes are pinned here:
    // dark resolves the surface token at 90% alpha, light keeps the neutral
    // surface at full opacity (its hover utility paints the same white). A
    // whole-control fade or a brand fill fails either branch.
    await expect
      .poll(async () => (await paintOf(page, CTA)).background.a, {
        timeout: 5_000,
      })
      .toBe(theme === 'dark' ? Math.round(255 * 0.9) : 255);

    const after = await paintOf(page, CTA);

    // The founder treatment is a surface transition, never a whole-control fade.
    expect(after.opacity).toBe('1');

    // Hue stays the neutral surface in both themes and both states.
    expect({ ...after.background, a: 255 }).toEqual(surface);
    expect({ ...after.background, a: 255 }).not.toEqual(brand);

    if (theme === 'dark') {
      // The 0.9 alpha is shipped behaviour: assert the effective paint over
      // the real canvas so a full-opacity regression is caught explicitly.
      expect(composite(after.background, canvas)).toEqual(
        composite({ ...surface, a: Math.round(255 * 0.9) }, canvas)
      );
      expect(composite(after.background, canvas)).not.toEqual(
        composite({ ...surface, a: 255 }, canvas)
      );
    } else {
      expect(after.background.a).toBe(255);
      expect(after.background).toEqual(before.background);
    }
  });

  test(`shows a visible keyboard focus ring [${theme}]`, async ({ page }) => {
    await openStory(page, theme);
    const cta = page.locator(CTA);

    const resting = await paintOf(page, CTA);

    await cta.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');

    const focused = await page.evaluate(sel => {
      const el = document.querySelector(sel);
      return {
        isActive: el === document.activeElement,
        focusVisible: el?.matches(':focus-visible') ?? false,
      };
    }, CTA);
    expect(focused.isActive).toBe(true);
    expect(focused.focusVisible).toBe(true);

    const paint = await paintOf(page, CTA);
    const outlinePainted =
      paint.outlineStyle !== 'none' &&
      parseFloat(paint.outlineWidth) > 0 &&
      paint.outlineColor.a > 0;
    const ringPainted = paint.boxShadow !== 'none';
    expect(
      outlinePainted || ringPainted,
      `no visible focus indicator (outline ${paint.outlineStyle} ${paint.outlineWidth} alpha ${paint.outlineColor.a}, shadow ${paint.boxShadow})`
    ).toBe(true);

    // The indicator must be a real change from rest, not an inherited style.
    expect(
      paint.outlineStyle !== resting.outlineStyle ||
        paint.boxShadow !== resting.boxShadow
    ).toBe(true);
  });
}

test('activates the provider link without leaving the runner', async ({
  page,
  context,
}) => {
  const requested: string[] = [];
  await context.route('https://open.spotify.com/**', async route => {
    requested.push(route.request().url());
    await route.abort();
  });

  const cta = await openStory(page, 'dark');
  await expect(cta).toHaveAttribute('href', SPOTIFY_URL);
  await expect(cta).toHaveAttribute('target', '_blank');
  expect((await cta.getAttribute('rel')) ?? '').toContain('noopener');

  const popupPromise = context
    .waitForEvent('page', { timeout: 5_000 })
    .catch(() => null);
  await cta.click();
  const popup = await popupPromise;

  await expect
    .poll(() => requested.length, { timeout: 15_000 })
    .toBeGreaterThan(0);
  expect(requested[0]).toBe(SPOTIFY_URL);
  if (popup) await popup.close().catch(() => undefined);
});

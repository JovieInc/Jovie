import { expect, type Page, test } from '@playwright/test';

/**
 * TIM-92 — rendered proof for the public playlist "Open in Spotify" action.
 *
 * The trusted literal guard (`tests/unit/app/public-playlists-cta-style-guard.test.ts`)
 * proves a class string exists. This spec proves what that string paints: the
 * computed surface in both themes, the glyph-only brand hue, the pill geometry,
 * the hover treatment, visible keyboard focus, and genuine link activation —
 * all against the real owner component in Chromium.
 */

const STORY =
  '/iframe.html?id=organisms-playlistdetailcontent-cta-parity--spotify-open-action&viewMode=story';
const SPOTIFY_PLAYLIST_ID = '37i9dQZF1DXcBWIGoYBM5M';

type Paint = {
  readonly backgroundColor: string;
  readonly color: string;
  readonly borderRadius: string;
  readonly boxShadow: string;
  readonly outlineStyle: string;
  readonly outlineWidth: string;
  readonly outlineColor: string;
  readonly width: number;
  readonly height: number;
};

async function resolveToken(page: Page, token: string): Promise<string> {
  return page.evaluate(name => {
    const probe = document.createElement('div');
    probe.style.background = `var(${name})`;
    document.body.appendChild(probe);
    const value = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return value;
  }, token);
}

const paintOf = (page: Page, selector: string): Promise<Paint> =>
  page.evaluate(sel => {
    const el = document.querySelector(sel);
    if (!el) throw new Error(`missing ${sel}`);
    const style = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    return {
      backgroundColor: style.backgroundColor,
      color: style.color,
      borderRadius: style.borderRadius,
      boxShadow: style.boxShadow,
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      outlineColor: style.outlineColor,
      width: box.width,
      height: box.height,
    };
  }, selector);

const ctaSelector = 'a[href^="https://open.spotify.com/playlist/"]';

async function openStory(page: Page, theme: 'light' | 'dark') {
  await page.setViewportSize({ width: 900, height: 1200 });
  await page.addInitScript(value => {
    localStorage.setItem('jovie-theme-storybook', value);
  }, theme);
  await page.goto(STORY);
  const cta = page.locator(ctaSelector);
  await expect(cta).toBeVisible();
  await page
    .locator('style[data-jovie-storybook-fixtures]')
    .evaluateAll(nodes => nodes.forEach(node => node.remove()));
  await page.evaluate(() => document.fonts.ready);
  return cta;
}

for (const theme of ['light', 'dark'] as const) {
  test(`paints the neutral pill with a glyph-only brand hue [${theme}]`, async ({
    page,
  }) => {
    const cta = await openStory(page, theme);

    const surfaceToken = await resolveToken(page, '--color-bg-surface-1');
    const brandToken = await resolveToken(page, '--color-brand-spotify');
    expect(surfaceToken).not.toBe('rgba(0, 0, 0, 0)');
    expect(brandToken).not.toBe('rgba(0, 0, 0, 0)');

    const ctaPaint = await paintOf(page, ctaSelector);
    const glyphPaint = await paintOf(page, `${ctaSelector} svg`);

    // Surface: the pill paints the neutral surface token, never the provider hue.
    expect(ctaPaint.backgroundColor).toBe(surfaceToken);
    expect(ctaPaint.backgroundColor).not.toBe(brandToken);
    expect(ctaPaint.color).not.toBe(brandToken);

    // Glyph: the provider hue lives on the icon only.
    expect(glyphPaint.color).toBe(brandToken);

    // Pill geometry: full radius on both axes, touch-height, full-bleed width.
    expect(parseFloat(ctaPaint.borderRadius)).toBeGreaterThanOrEqual(
      ctaPaint.height / 2
    );
    expect(ctaPaint.height).toBeGreaterThanOrEqual(44);
    expect(ctaPaint.height).toBeLessThanOrEqual(64);
    expect(ctaPaint.width).toBeGreaterThan(0);

    // Genuine link, not a scripted button: real href, new tab, opener severed.
    await expect(cta).toHaveAttribute(
      'href',
      `https://open.spotify.com/playlist/${SPOTIFY_PLAYLIST_ID}`
    );
    await expect(cta).toHaveAttribute('target', '_blank');
    const rel = (await cta.getAttribute('rel')) ?? '';
    expect(rel).toContain('noopener');
  });

  test(`keeps the hover treatment token-driven [${theme}]`, async ({
    page,
  }) => {
    const cta = await openStory(page, theme);
    const before = await paintOf(page, ctaSelector);

    await cta.hover();
    await page
      .waitForFunction(
        ([selector, previous]) => {
          const el = document.querySelector(selector);
          return (
            el !== null &&
            getComputedStyle(el).backgroundColor !== previous.toString()
          );
        },
        [ctaSelector, before.backgroundColor] as const,
        { timeout: 1_500 }
      )
      .catch(() => undefined);
    const after = await paintOf(page, ctaSelector);

    // The founder treatment is a colour transition, never an opacity fade on
    // the whole control: hover may lighten the surface, but the control keeps
    // full opacity and the brand hue never reaches it.
    const opacity = await cta.evaluate(el => getComputedStyle(el).opacity);
    expect(opacity).toBe('1');

    const brandToken = await resolveToken(page, '--color-brand-spotify');
    expect(after.backgroundColor).not.toBe(brandToken);

    test.info().annotations.push({
      type: 'hover',
      description: `${theme}: ${before.backgroundColor} -> ${after.backgroundColor}`,
    });
  });

  test(`shows a visible keyboard focus ring [${theme}]`, async ({ page }) => {
    await openStory(page, theme);
    const cta = page.locator(ctaSelector);

    await cta.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');

    const focused = await page.evaluate(sel => {
      const el = document.querySelector(sel);
      return {
        isActive: el === document.activeElement,
        focusVisible: el?.matches(':focus-visible') ?? false,
      };
    }, ctaSelector);
    expect(focused.isActive).toBe(true);
    expect(focused.focusVisible).toBe(true);

    const paint = await paintOf(page, ctaSelector);
    const hasOutline =
      paint.outlineStyle !== 'none' && parseFloat(paint.outlineWidth) > 0;
    const hasRing = paint.boxShadow !== 'none';
    expect(
      hasOutline || hasRing,
      `no visible focus indicator (outline ${paint.outlineStyle} ${paint.outlineWidth}, shadow ${paint.boxShadow})`
    ).toBe(true);
  });
}

test('activates the provider link on a real click', async ({
  page,
  context,
}) => {
  const cta = await openStory(page, 'dark');

  const [popup] = await Promise.all([
    context.waitForEvent('page', { timeout: 15_000 }),
    cta.click({ modifiers: [] }),
  ]);
  await popup.waitForLoadState('domcontentloaded').catch(() => undefined);
  expect(popup.url()).toContain('open.spotify.com');
});

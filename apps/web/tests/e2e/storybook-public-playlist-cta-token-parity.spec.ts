import { expect, type Page, test } from '@playwright/test';

/**
 * TIM-92 — rendered proof for the public playlist "Open in Spotify" action.
 *
 * The trusted literal guard (`tests/unit/app/public-playlists-cta-style-guard.test.ts`)
 * proves a class string exists. This spec proves what that string paints and
 * does: the neutral surface per theme, the glyph-only brand hue, the pill
 * geometry, the shipped hover treatment, visible keyboard focus, and genuine
 * link activation — against the real owner component in Chromium.
 *
 * Colours are compared in browser-native sRGB bytes, never as serialized
 * strings: Chromium serializes the shipped dark resting surface as
 * `oklab(… / 0.9)`, so equality against a resolved `rgb()` token is a false red.
 *
 * The paint half of this proof also runs in the focused browser lane as story
 * play functions (`PlaylistDetailContent.ctaParity.stories.tsx`); this spec adds
 * the input-driven half — real pointer hover, real keyboard focus, real click.
 */

const STORY =
  '/iframe.html?id=organisms-playlistdetailcontent-cta-parity--spotify-open-action-dark&viewMode=story';
const SPOTIFY_PLAYLIST_ID = '37i9dQZF1DXcBWIGoYBM5M';
const SPOTIFY_URL = `https://open.spotify.com/playlist/${SPOTIFY_PLAYLIST_ID}`;
const CTA = 'a[href^="https://open.spotify.com/playlist/"]';

for (const [browser, width, height] of [
  ['Instagram', 390, 844],
  ['TikTok', 390, 844],
  ['Desktop', 1440, 900],
] as const) {
  test.describe(`Private playlist draft in ${browser}`, () => {
    test.use({
      viewport: { width, height },
      colorScheme: 'dark',
      userAgent: `Mozilla/5.0 AppleWebKit/605.1.15 ${browser}`,
    });
    test('opens and closes the preview without a usable input, storage write or request', async ({
      page,
    }) => {
      await page.addInitScript(() =>
        localStorage.setItem('jovie-theme-storybook', 'dark')
      );
      await page.route('https://open.spotify.com/**', route => route.abort());
      if (width === 390) {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      }
      await page.goto(
        '/iframe.html?id=playlists-private-draft--populated&viewMode=story'
      );
      const frame = page.frameLocator('iframe[title="Private draft"]');
      await expect(
        frame.getByRole('heading', { name: 'After the Last Ferry' })
      ).toBeVisible();
      await expect(frame.getByRole('link', { name: 'Listen' })).toBeVisible();
      await expect(frame.locator('img')).toHaveJSProperty('complete', true);
      await expect(frame.locator('img')).not.toHaveJSProperty(
        'naturalWidth',
        0
      );
      const requests: string[] = [];
      page.on('request', request => {
        if (request.frame().parentFrame()) requests.push(request.method());
      });
      const storage = () =>
        frame
          .locator('body')
          .evaluate(() => JSON.stringify([localStorage, sessionStorage]));
      const before = await storage();
      await frame.getByRole('button', { name: 'Submit a Song' }).click();
      const dialog = frame.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(
        dialog.getByText("Preview. Songs can't be sent yet.")
      ).toBeVisible();
      await expect(
        dialog.getByRole('button', { name: 'Submit a Song' })
      ).toBeDisabled();
      await expect(
        dialog.locator(
          'form, input:enabled, textarea:enabled, [contenteditable]'
        )
      ).toHaveCount(0);
      await dialog.getByRole('button', { name: 'Close' }).click();
      await expect(dialog).toBeHidden();
      expect(await storage()).toBe(before);
      expect(requests).toEqual([]);
      await page.goto(
        '/iframe.html?id=playlists-private-draft--extended-title&viewMode=story'
      );
      await expect(
        frame.getByRole('heading', { name: /Where the ferry turns 🌊/ })
      ).toBeVisible();
      expect(
        await frame
          .locator('body')
          .evaluate(body => body.scrollWidth <= window.innerWidth)
      ).toBe(true);
    });
  });
}

test('staff can create and revoke an invented draft without an email field', async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem('jovie-theme-storybook', 'dark')
  );
  await page.goto(
    '/iframe.html?id=admin-playlist-drafts--populated&viewMode=story'
  );
  await expect(page.getByText('After the Last Ferry')).toBeVisible();
  await expect(page.locator('input')).toHaveCount(3);
  await page
    .getByLabel('Playlist link')
    .fill('https://open.spotify.com/playlist/ExamplePlaylist0000001');
  await page.getByLabel('Playlist name').fill('New Moon');
  await page.getByLabel('Curator name').fill('Indigo Vale');
  await page.getByRole('button', { name: 'Create' }).click();
  const created = page.getByRole('listitem').filter({ hasText: 'New Moon' });
  await created.getByRole('button', { name: 'Copy Link' }).click();
  await expect(
    page.getByText('This link expired or was switched off.')
  ).toBeVisible();
  await created.getByRole('button', { name: 'Switch Off' }).click();
  await created.getByRole('button', { name: 'Confirm Switch Off' }).click();
  await expect(created).toHaveCount(0);
  await expect(page.getByText('After the Last Ferry')).toBeVisible();
});

/** Measured shipped behaviour: light rests opaque, dark rests at 90% alpha. */
const REST_ALPHA: Record<'light' | 'dark', number> = {
  light: 255,
  dark: Math.round(255 * 0.9),
};

type Rgba = {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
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

async function canvasColor(page: Page): Promise<Rgba> {
  const color = await page.evaluate(
    () => getComputedStyle(document.body).backgroundColor
  );
  return sampleSrgb(page, color);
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

/**
 * Wait for the element's own transition/animation lifecycle to finish, then
 * for two frame boundaries. Sampling before this would read the pre-transition
 * value (an opacity of 1 that has not yet settled), which is exactly the false
 * green this proof must not produce.
 */
async function settleTransitions(page: Page, selector: string) {
  await page.evaluate(async sel => {
    const el = document.querySelector(sel);
    if (!el) throw new Error(`missing ${sel}`);
    const animations =
      typeof el.getAnimations === 'function'
        ? el.getAnimations({ subtree: true })
        : [];
    await Promise.all(animations.map(a => a.finished.catch(() => undefined)));
    await new Promise<void>(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    );
  }, selector);
}

async function openStory(page: Page, theme: 'light' | 'dark') {
  await page.setViewportSize({ width: 900, height: 1200 });
  await page.addInitScript(value => {
    localStorage.setItem('jovie-theme-storybook', value);
  }, theme);
  await page.goto(
    STORY.replace(
      '--spotify-open-action-dark',
      `--spotify-open-action-${theme}`
    )
  );
  const cta = page.locator(CTA);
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
    await openStory(page, theme);

    const surface = await resolveToken(page, '--color-bg-surface-1');
    const brand = await resolveToken(page, '--color-brand-spotify');
    expect(surface.a).toBe(255);
    expect(brand.a).toBe(255);

    const cta = await paintOf(page, CTA);
    const glyph = await paintOf(page, `${CTA} svg`);

    // Surface: the neutral surface token, at the shipped per-theme alpha.
    expect({ ...cta.background, a: 255 }).toEqual(surface);
    expect(cta.background.a).toBe(REST_ALPHA[theme]);

    // Effective pixels: the translucent dark surface must composite over the
    // real canvas exactly as the token at that alpha does.
    const canvas = await canvasColor(page);
    expect(composite(cta.background, canvas)).toEqual(
      composite({ ...surface, a: REST_ALPHA[theme] }, canvas)
    );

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

  test(`measures the shipped hover treatment with a real pointer [${theme}]`, async ({
    page,
  }) => {
    await openStory(page, theme);

    const before = await paintOf(page, CTA);
    const box = await page.locator(CTA).boundingBox();
    if (!box) throw new Error('no bounding box for the CTA');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect
      .poll(
        () =>
          page.evaluate(
            sel => document.querySelector(sel)?.matches(':hover') ?? false,
            CTA
          ),
        { timeout: 5_000 }
      )
      .toBe(true);

    // Sample only after the hover state has settled, never on the first
    // pre-transition read.
    await settleTransitions(page, CTA);
    const after = await paintOf(page, CTA);

    // Shipped truth, measured: no whole-control fade in either state, and no
    // paint change on hover. The light hover utility repeats the light surface
    // and dark has no hover rule at all, so this pins today's behaviour rather
    // than an aspiration; the intent mismatch is reported in the packet.
    expect(before.opacity).toBe('1');
    expect(after.opacity).toBe('1');
    expect(after.background).toEqual(before.background);
    expect(after.color).toEqual(before.color);

    // Byte-identical hover paint is the measured shipped behaviour (recorded
    // as a separate product observation): the resting and hovered effective
    // pixels must both composite to the token at the shipped alpha.
    const canvas = await canvasColor(page);
    const surface = await resolveToken(page, '--color-bg-surface-1');
    for (const sample of [before.background, after.background]) {
      expect(composite(sample, canvas)).toEqual(
        composite({ ...surface, a: REST_ALPHA[theme] }, canvas)
      );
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

import { expect, type Locator, test } from '@playwright/test';
import { websiteNames, websitePaste } from '../fixtures/artist-websites';

test.use({ colorScheme: 'dark' });

function captionContrast(locator: Locator) {
  return locator.evaluate(element => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d')!;
    const rgba = (color: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      return [...ctx.getImageData(0, 0, 1, 1).data];
    };
    const luminance = (rgb: number[]) => {
      const linear = rgb.slice(0, 3).map(value => {
        const srgb = value / 255;
        return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
      });
      return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
    };
    const foreground = rgba(getComputedStyle(element).color);

    for (let node: Element | null = element; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      const background = rgba(style.backgroundColor);
      if (style.backgroundImage !== 'none' || style.opacity !== '1') return 0;
      if (background[3] === 0) continue;
      if (background[3] !== 255 || foreground[3] !== 255) return 0;
      const l1 = luminance(foreground);
      const l2 = luminance(background);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }
    return 0;
  });
}

for (const portrait of ['bright', 'dark', 'mixed']) {
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 2560, height: 1440 },
  ]) {
    test(`${portrait} portrait keeps the caption readable at ${viewport.width}px`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize(viewport);
      await page.goto(
        `/iframe.html?id=profile-profiledesktopsurface-states--${portrait}-portrait&viewMode=story&globals=theme:dark`
      );
      const cover = page.getByTestId('profile-desktop-cover');
      const image = cover.locator('img');
      await expect(image).toBeVisible({ timeout: 60_000 });
      await expect
        .poll(() =>
          image.evaluate(element => {
            const { naturalWidth, naturalHeight } = element as HTMLImageElement;
            return naturalHeight > 0 ? naturalWidth / naturalHeight : 0;
          })
        )
        .toBeCloseTo(4 / 5, 2);
      // People are circular (Tim, 2026-12-23): the portrait is a square
      // box with a full radius that crops to fill and never squashes.
      await expect(image).toHaveCSS('object-fit', 'cover');
      const shape = await cover.evaluate(element => {
        const rect = element.getBoundingClientRect();
        return {
          width: rect.width,
          height: rect.height,
          radius: Number.parseFloat(
            getComputedStyle(element).borderTopLeftRadius
          ),
        };
      });
      expect(Math.abs(shape.width - shape.height)).toBeLessThanOrEqual(1);
      expect(shape.radius).toBeGreaterThanOrEqual(shape.width / 2 - 1);

      const artist = page.getByRole('link', {
        name: 'Midnight Radio',
        exact: true,
      });
      await expect(artist).toBeVisible();
      // Nothing sits on the photo (DESIGN.md: never cover a face or a
      // person): the identity block starts beside the circle.
      const media = (await cover.boundingBox())!;
      expect((await artist.boundingBox())!.x).toBeGreaterThanOrEqual(
        media.x + media.width
      );

      const caption = page.getByTestId('profile-desktop-caption');
      const badge = caption.getByRole('img', {
        name: 'Verified Jovie Profile',
      });
      const release = caption.getByText('After the Signal', { exact: true });
      const action = caption.getByRole('button', { name: 'Listen' });
      const social = caption.getByRole('link', {
        name: 'Follow Midnight Radio on Instagram',
      });

      for (const target of [caption, badge, release, action, social]) {
        await expect(target).toBeVisible();
        const box = (await target.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(media.x + media.width);
      }

      const contrast = {
        artist: await captionContrast(artist),
        release: await captionContrast(release),
        action: await captionContrast(action),
        social: await captionContrast(social),
      };
      expect(contrast.artist).toBeGreaterThanOrEqual(3);
      expect(contrast.release).toBeGreaterThanOrEqual(4.5);
      expect(contrast.action).toBeGreaterThanOrEqual(4.5);
      expect(contrast.social).toBeGreaterThanOrEqual(3);
      await testInfo.attach('caption-contrast.json', {
        body: JSON.stringify(contrast),
        contentType: 'application/json',
      });

      await page.getByRole('button', { name: 'Menu', exact: true }).focus();
      for (const target of [artist, action, social]) {
        const focusPaint = () =>
          target.evaluate(element => {
            const style = getComputedStyle(element);
            return `${style.boxShadow} ${style.outline}`;
          });
        const unfocusedPaint = await focusPaint();
        await page.keyboard.press('Tab');
        await expect(target).toBeFocused();
        await expect.poll(focusPaint).not.toBe(unfocusedPaint);
      }
    });
  }
}

test('the public profile still uses its compact identity and Listen at 390px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    '/iframe.html?id=profile-publicprofilefixture--claimed&viewMode=story&globals=theme:dark'
  );
  const compact = page.getByTestId('profile-compact-shell');
  const artist = compact.getByRole('link', { name: 'Unfazed', exact: true });
  // The featured release has its own Listen link, so scope to the identity.
  const action = compact
    .getByTestId('profile-identity-actions')
    .getByRole('link', { name: 'Listen', exact: true });
  const social = compact.getByRole('link', {
    name: 'Follow Unfazed on Instagram',
  });
  await expect(artist).toBeVisible({ timeout: 60_000 });
  await expect(action).toHaveAttribute('href', '/unfazed/listen');
  await expect(page.getByTestId('profile-desktop-caption')).toBeHidden();
  await artist.focus();
  await page.keyboard.press('Tab');
  await expect(action).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(social).toBeFocused();
});

test('a short artist name stays on one line in the narrowest desktop identity header', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1180, height: 932 });
  await page.goto(
    '/iframe.html?id=profile-publicprofilefixture--claimed&viewMode=story&globals=theme:dark&args=fanCapture:true'
  );
  const caption = page.getByTestId('profile-desktop-caption');
  const artist = caption.getByRole('link', { name: 'Unfazed', exact: true });
  await expect(page.getByTestId('profile-desktop-alerts-card')).toBeVisible({
    timeout: 60_000,
  });
  await expect(artist).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  expect(
    await artist.evaluate(element => {
      const range = document.createRange();
      range.selectNodeContents(element.querySelector('span')!);
      return range.getClientRects().length;
    })
  ).toBe(1);
});

const websiteStory = 'profile-artistwebsites--website-review';

for (const [width, app] of [
  [390, 'Instagram 100.0'],
  [390, 'TikTok 30.0'],
  [1440, 'Desktop'],
] as const) {
  test.describe(`${app} at ${width}`, () => {
    test.use({
      colorScheme: 'dark',
      userAgent: `Mozilla/5.0 AppleWebKit/605.1.15 ${app}`,
      viewport: { width, height: 900 },
    });
    test('the profile identity shows and opens only the two accepted websites', async ({
      page,
    }, info) => {
      const origin = new URL(
        info.project.use.baseURL ?? 'http://localhost:6006'
      ).origin;
      const taps: string[] = [];
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname.startsWith('/api/'))
          return route.fulfill({ json: {} });
        if (url.pathname.startsWith('/out/')) {
          taps.push(url.pathname);
          return route.fulfill({ status: 204 });
        }
        return route.continue();
      });
      const story = new URL('/iframe.html', origin);
      story.searchParams.set('id', websiteStory);
      story.searchParams.set('viewMode', 'story');
      story.searchParams.set('globals', 'theme:dark');
      await page.goto(story.href);
      await expect(page.getByLabel('Add Link')).toBeVisible({
        timeout: 60_000,
      });
      await page.getByLabel('Add Link').evaluate((input, text) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', text);
        input.dispatchEvent(
          new ClipboardEvent('paste', {
            bubbles: true,
            cancelable: true,
            clipboardData,
          })
        );
      }, websitePaste);
      for (const [index, title] of websiteNames) {
        await page.getByLabel(`Link name ${index}`).fill(title);
      }
      await page.getByRole('button', { name: 'Add to page' }).click();
      await expect(page.getByText('Added', { exact: true })).toHaveCount(2);
      await expect(
        page.getByText('This address is not safe to open.')
      ).toBeVisible();
      await page.screenshot({ path: info.outputPath(`review-${width}.png`) });
      await page.getByRole('button', { name: 'Done' }).click();
      const identity = page.getByTestId(
        width === 390 ? 'profile-compact-shell' : 'profile-desktop-caption'
      );
      await expect(identity).toBeVisible();
      const links = identity.getByRole('navigation', { name: 'Artist Links' });
      await expect(links.getByRole('link')).toHaveCount(2);
      await expect(links).toBeInViewport();
      await expect(page).toHaveURL(story.href);
      await page.screenshot({ path: info.outputPath(`profile-${width}.png`) });
      for (const name of ['Billets', 'Boutique']) {
        await links.getByRole('link', { name }).click();
      }
      await expect
        .poll(() => taps)
        .toEqual(['/out/w_qrstuvwxyz012345', '/out/w_abcdefghijklmnop']);
    });
  });
}

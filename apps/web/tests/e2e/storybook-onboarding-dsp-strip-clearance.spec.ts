import { expect, type Locator, test } from '@playwright/test';

/**
 * JOV-7192: the onboarding DSP match strip used to sit on the Listen now
 * pill inside the /start phone preview (golden-path keyframe anonymous-chat).
 * These viewports match that journey: Desktop Chrome 1280×720, and the
 * public-profile mobile keyframe 390×844 where the inline rail is shown.
 */

const STORY_PREFIX = 'features-onboarding-onboardingprofilerail';

const VIEWPORTS = [
  {
    id: 'desktop',
    story: 'side-clearance',
    width: 1280,
    height: 720,
  },
  {
    id: 'desktop',
    story: 'side-clearance',
    width: 1280,
    height: 800,
  },
  {
    id: 'desktop',
    story: 'side-clearance',
    width: 1280,
    height: 900,
  },
  {
    id: 'mobile',
    story: 'inline-clearance',
    width: 390,
    height: 844,
  },
] as const;

type Box = { x: number; y: number; width: number; height: number };

function intersects(a: Box, b: Box): Box {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  return {
    x,
    y,
    width: Math.max(0, right - x),
    height: Math.max(0, bottom - y),
  };
}

function overlaps(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

async function readBox(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  expect(
    box,
    await locator.evaluate(element => element.tagName)
  ).not.toBeNull();
  return box as Box;
}

for (const viewport of VIEWPORTS) {
  test(`keeps the DSP match strip clear of Listen now at ${viewport.id} (${viewport.width}x${viewport.height})`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({
      width: viewport.width,
      height: viewport.height,
    });
    await page.goto(
      `/iframe.html?id=${STORY_PREFIX}--${viewport.story}&viewMode=story`,
      { waitUntil: 'domcontentloaded' }
    );

    const phone = page.getByTestId('onboarding-phone-preview');
    // The visible screen is the aspect-ratio `.mobile-web-screen`, which can
    // overflow a height-clamped frame. Measure it, not the frame's box: the
    // 2026-10-03 golden-path blocker was the screen overflowing under the
    // strip while the frame box itself cleared it.
    const screen = page.locator('[data-device="mobile-web"]').first();
    const strip = page.getByTestId('onboarding-dsp-match-strip');
    const cta = phone.getByRole('link', { name: 'Listen now' });
    await expect(phone).toBeVisible();
    await expect(strip).toBeVisible();
    await expect(cta).toBeVisible();

    const screenBox = await readBox(screen);
    const stripBox = await readBox(strip);
    const ctaBox = await readBox(cta);
    const name = phone.getByRole('link', { name: 'Test Artist' }).first();
    const initialNameBox = await readBox(name);

    // The pinned strip starts above the identity. On mobile, revealing the
    // CTA scrolls the profile inside the phone while the strip stays pinned.
    expect(
      stripBox.y + stripBox.height,
      `DSP strip reaches the profile identity at ${viewport.id} before scrolling`
    ).toBeLessThanOrEqual(initialNameBox.y);

    if (viewport.id === 'desktop') {
      // As rendered in the golden-path keyframe: no scrolling, the whole
      // CTA is on screen and clear of the strip.
      expect(ctaBox.x).toBeGreaterThanOrEqual(screenBox.x);
      expect(ctaBox.y).toBeGreaterThanOrEqual(screenBox.y);
      expect(ctaBox.x + ctaBox.width).toBeLessThanOrEqual(
        screenBox.x + screenBox.width
      );
      expect(
        ctaBox.y + ctaBox.height,
        `Listen now is cut off by the phone at ${viewport.id}`
      ).toBeLessThanOrEqual(screenBox.y + screenBox.height + 1);
      const railBox = await readBox(
        page.getByTestId('onboarding-profile-rail')
      );
      expect(
        ctaBox.y + ctaBox.height,
        'Listen now is cut off by the visible desktop preview'
      ).toBeLessThanOrEqual(
        Math.min(railBox.y + railBox.height, viewport.height) + 1
      );
    } else {
      // The inline phone is shorter than the home card; bring the CTA into
      // the phone before measuring.
      await cta.scrollIntoViewIfNeeded();
    }

    const visibleScreen = await readBox(screen);
    const visibleStrip = await readBox(strip);
    const visibleCta = intersects(await readBox(cta), visibleScreen);
    expect(
      visibleCta.height,
      `Listen now is clipped inside the phone at ${viewport.id}`
    ).toBeGreaterThan(8);
    expect(
      overlaps(visibleCta, visibleStrip),
      `DSP strip overlaps Listen now at ${viewport.id}: cta=${JSON.stringify(visibleCta)} strip=${JSON.stringify(visibleStrip)} screen=${JSON.stringify(visibleScreen)}`
    ).toBe(false);
    const visibleName = intersects(await readBox(name), visibleScreen);
    expect(
      overlaps(visibleName, visibleStrip),
      `DSP strip overlaps the visible profile identity at ${viewport.id}`
    ).toBe(false);

    await testInfo.attach(`preview-${viewport.width}x${viewport.height}.png`, {
      body: await page.screenshot(),
      contentType: 'image/png',
    });
  });
}

for (const viewport of [
  { id: 'desktop', height: 720, fontSize: 16 },
  { id: 'short desktop', height: 407, fontSize: 16 },
  { id: 'enlarged text', height: 720, fontSize: 24 },
]) {
  test(`keeps preview details reachable by scrolling at ${viewport.id}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1280, height: viewport.height });
    await page.goto(
      `/iframe.html?id=${STORY_PREFIX}--side-clearance&viewMode=story`,
      { waitUntil: 'domcontentloaded' }
    );
    const rail = page.getByTestId('onboarding-profile-rail');
    const followers = rail.getByText('12.3K Spotify followers');
    await expect(followers).toBeVisible();
    await page.evaluate(fontSize => {
      document.documentElement.style.fontSize = `${fontSize}px`;
    }, viewport.fontSize);

    const railBox = await readBox(rail);
    // The phone has its own scroll area. Use the rail's persistent gutter so
    // both gestures target the outer preview before and after it scrolls.
    await page.mouse.move(railBox.x + railBox.width - 4, railBox.y + 4);
    // A wheel gesture exercises user reachability. scrollIntoView can move an
    // overflow:hidden element programmatically and hide the actual defect.
    await page.mouse.wheel(0, 3000);
    await expect
      .poll(
        async () => {
          const details = await readBox(followers);
          const visibleRail = intersects(await readBox(rail), {
            x: 0,
            y: 0,
            width: 1280,
            height: viewport.height,
          });
          const visibleDetails = intersects(details, visibleRail);
          return visibleDetails.height >= details.height - 1;
        },
        {
          message:
            'Follower details remain clipped after scrolling the preview',
        }
      )
      .toBe(true);

    await page.mouse.move(railBox.x + railBox.width - 4, railBox.y + 4);
    await page.mouse.wheel(0, -3000);
    const badge = rail.getByTestId('onboarding-profile-preview-badge');
    await expect
      .poll(
        async () => {
          const badgeBox = await readBox(badge);
          const visible = intersects(badgeBox, await readBox(rail));
          return visible.height >= badgeBox.height - 1 && badgeBox.y >= 0;
        },
        {
          message:
            'Preview header cannot be reached after returning to the top',
        }
      )
      .toBe(true);

    await rail.focus();
    await expect(rail).toBeFocused();
    await page.keyboard.press('End');
    await expect
      .poll(
        () =>
          rail.evaluate(element =>
            Math.abs(
              element.scrollHeight - element.clientHeight - element.scrollTop
            )
          ),
        { message: 'Preview bottom remains unreachable after pressing End' }
      )
      .toBeLessThanOrEqual(1);
    await expect(followers).toBeInViewport({ ratio: 1 });
    const screenshot = testInfo.outputPath('rail-keyboard-end.png');
    await page.screenshot({ path: screenshot });
    await testInfo.attach('rail-keyboard-end.png', {
      path: screenshot,
      contentType: 'image/png',
    });
  });
}

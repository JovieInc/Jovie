import { expect, type Locator, type Page, test } from '@playwright/test';

// JOV-17820: a phone Studio must keep every dock control on screen and tappable.
// The live story mounts the real TeleprompterStudio. Storybook has no camera,
// so the story paints a canvas stream the take recorder can keep.
const STORY_ID = 'features-teleprompterstudio-teleprompterstudio--live';
const VIEWPORTS = [
  { name: '360', width: 360, height: 800 },
  { name: '390', width: 390, height: 844 },
] as const;

test.use({ actionTimeout: 8_000, colorScheme: 'dark' });

async function expectOnScreen(page: Page, control: Locator, name: string) {
  await expect(control, `${name} is visible`).toBeVisible();
  const box = await control.boundingBox();
  const viewport = page.viewportSize();
  expect(box, `${name} has a box`).not.toBeNull();
  expect(viewport, 'viewport is set').not.toBeNull();
  if (!box || !viewport) return;
  expect(box.x, `${name} left`).toBeGreaterThanOrEqual(0);
  expect(box.y, `${name} top`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${name} right`).toBeLessThanOrEqual(
    viewport.width + 0.5
  );
  expect(box.y + box.height, `${name} bottom`).toBeLessThanOrEqual(
    viewport.height + 0.5
  );
}

async function expectTappable(page: Page, control: Locator, name: string) {
  await expectOnScreen(page, control, name);
  await expect(control, `${name} is enabled`).toBeEnabled();
  const hit = await control.evaluate(element => {
    const rect = element.getBoundingClientRect();
    const top = document.elementFromPoint(
      rect.x + rect.width / 2,
      rect.y + rect.height / 2
    );
    return element === top || element.contains(top);
  });
  expect(hit, `${name} receives the tap at its center`).toBe(true);
}

async function expectDockReachable(page: Page, label: string) {
  const dock = page.getByRole('region', {
    name: 'Studio Controls',
    exact: true,
  });
  await expect(dock).toBeVisible();
  const controls = dock.getByRole('button');
  const count = await controls.count();
  expect(count, `${label} dock has controls`).toBeGreaterThanOrEqual(6);
  for (let index = 0; index < count; index += 1) {
    const control = controls.nth(index);
    const name =
      (await control.getAttribute('aria-label')) ||
      (await control.innerText()).replace(/\s+/g, ' ').trim() ||
      `control ${index}`;
    // Takes stays disabled until a take exists. It still has to sit on screen.
    if (await control.isDisabled()) await expectOnScreen(page, control, name);
    else await expectTappable(page, control, `${label} ${name}`);
  }
  await expect(
    dock.getByRole('button', { name: /^Takes/ }),
    `${label} Takes`
  ).toBeVisible();
  await expect(
    dock.getByRole('button', { name: 'Light', exact: true })
  ).toBeVisible();
  await expect(
    dock.getByRole('button', { name: 'Voice', exact: true })
  ).toBeVisible();
}

async function openLiveStudio(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.addInitScript(() => {
    localStorage.removeItem('jovie:teleprompter-studio:ring-light');
  });
  await page.goto(`/iframe.html?id=${STORY_ID}&viewMode=story`);
  await expect(page.getByTestId('teleprompter-studio')).toBeVisible();
  await expect(page.getByTestId('teleprompter-studio-record')).toBeEnabled();
}

for (const viewport of VIEWPORTS) {
  test(`phone Studio dock controls stay reachable at ${viewport.name}`, async ({
    page,
  }) => {
    await openLiveStudio(page, viewport.width, viewport.height);
    await expectDockReachable(page, `${viewport.name} default`);

    const light = page.getByRole('button', { name: 'Light', exact: true });
    await light.click();
    const panel = page.getByTestId('teleprompter-studio-light');
    await expect(panel).toBeVisible();
    await expectOnScreen(page, panel, `${viewport.name} light panel`);
    await panel.getByRole('radio', { name: 'Full White', exact: true }).click();
    await expectDockReachable(page, `${viewport.name} Full White`);
    await panel.getByRole('radio', { name: 'Edges', exact: true }).click();
    await panel.getByRole('radio', { name: 'Wide', exact: true }).click();
    await expectDockReachable(page, `${viewport.name} Wide`);
    await light.click();
    await expect(panel).toBeHidden();

    const voice = page.getByRole('button', { name: 'Voice', exact: true });
    const voicePressed = await voice.getAttribute('aria-pressed');
    await voice.click();
    await expect(voice).toHaveAttribute(
      'aria-pressed',
      voicePressed === 'true' ? 'false' : 'true'
    );

    const camera = page.getByTestId('teleprompter-studio-camera');
    const cameraStartedAt = await camera.evaluate(
      (video: HTMLVideoElement) => video.currentTime
    );
    await page.getByTestId('teleprompter-studio-record').click();
    await expect(
      page.getByRole('button', { name: 'Stop recording', exact: true })
    ).toBeVisible();
    // Storybook freezes Date.now, so the take clock stays at 0:00. The camera
    // clock still advances. Stop after the recorder's first one-second slice
    // and before the dock hides.
    await expect
      .poll(() =>
        camera.evaluate((video: HTMLVideoElement) => video.currentTime)
      )
      .toBeGreaterThan(cameraStartedAt + 1.2);
    await page
      .getByRole('button', { name: 'Stop recording', exact: true })
      .click();

    const takes = page.getByRole('button', { name: /^Takes/ });
    await expect(takes).toBeEnabled();
    await expectTappable(page, takes, `${viewport.name} Takes`);
    await takes.click();
    const sheet = page.getByTestId('teleprompter-studio-takes');
    await expect(sheet).toBeVisible();
    // The story has no signed-in user, so the take stays local and Retry shows.
    const retry = sheet.getByRole('button', { name: 'Retry', exact: true });
    await expect(retry).toBeVisible();
    await expectTappable(page, retry, `${viewport.name} Retry`);
    await expectOnScreen(
      page,
      sheet.getByRole('button', { name: 'Close takes', exact: true }),
      `${viewport.name} Close takes`
    );
  });
}

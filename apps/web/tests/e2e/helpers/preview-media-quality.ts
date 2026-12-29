import { expect, type Locator } from '@playwright/test';
import { isForcedCapsElement } from '../../../../../scripts/lib/design-rules/forced-caps.mjs';

/**
 * Truthful preview checks (2026-11-08). The Golden Path used to pass when the
 * preview's release count was at least one, even while the release artwork
 * was empty grey shapes and the page shouted in all caps. These checks fail on
 * what a visitor actually sees.
 */

const MEDIA_TIMEOUT_MS = 15_000;

async function readImage(img: Locator) {
  return img.evaluate(element => {
    const image = element as HTMLImageElement;
    const style = getComputedStyle(image);
    return {
      painted:
        image.complete &&
        image.naturalWidth > 0 &&
        style.visibility !== 'hidden' &&
        Number(style.opacity) > 0,
      src: image.currentSrc || image.src,
    };
  });
}

async function expectImagePainted(img: Locator, what: string): Promise<void> {
  await expect(
    img,
    `${what} rendered a placeholder instead of the source image`
  ).toHaveCount(1, { timeout: MEDIA_TIMEOUT_MS });
  await expect
    .poll(async () => (await readImage(img)).painted, {
      message: `${what} did not paint within ${MEDIA_TIMEOUT_MS / 1000}s`,
      timeout: MEDIA_TIMEOUT_MS,
    })
    .toBe(true);
}

/**
 * No visible text inside `scope` is forced into capitals by CSS. Artist and
 * release names keep their own spelling; this only bans the UI shouting.
 */
export async function expectNoForcedCaps(scope: Locator): Promise<void> {
  // Read each element's computed style in the page, judge it with the shared
  // all-caps rule (scripts/lib/design-rules/forced-caps.mjs) here.
  const elements = await scope.evaluate(root =>
    Array.from(root.querySelectorAll('*')).map(element => {
      const style = getComputedStyle(element);
      return {
        textTransform: style.textTransform,
        display: style.display,
        visibility: style.visibility,
        ownText: Array.from(element.childNodes)
          .filter(node => node.nodeType === Node.TEXT_NODE)
          .map(node => node.textContent?.trim() ?? '')
          .join(' ')
          .trim(),
      };
    })
  );
  const shouting = elements
    .filter(element => isForcedCapsElement(element))
    .map(element => element.ownText);
  expect(shouting, 'UI text is forced into all caps').toEqual([]);
}

const SKELETON_SELECTOR =
  '[aria-busy="true"], [data-skeleton], .animate-pulse, [class*="skeleton" i]';

/**
 * Step 2 of /start shows the artist's own music (JOV-9758, JOV-17962): the
 * artist is named, every cover on screen is a loaded image with a title, and
 * nothing is still a loading skeleton. `releases` is the count it reports.
 */
export async function expectMusicStepIsReal(
  step: Locator,
  artistName: string,
  releases: number
): Promise<void> {
  await expect(step).toHaveAttribute('data-music-state', 'ready');
  await expect(
    step.getByText(artistName, { exact: true }),
    'Step 2 did not name the artist'
  ).toBeVisible();
  await expect(
    step.locator(SKELETON_SELECTOR).filter({ visible: true }),
    'Step 2 still shows a loading skeleton'
  ).toHaveCount(0, { timeout: MEDIA_TIMEOUT_MS });
  await expectNoForcedCaps(step);
  if (releases === 0) return;

  const covers = step.getByRole('listitem').filter({ visible: true });
  expect(await covers.count(), 'Step 2 shows no release cover').toBeGreaterThan(
    0
  );
  for (const cover of await covers.all()) {
    const image = cover.locator('img');
    await expectImagePainted(image, 'Release cover');
    expect(
      ((await image.getAttribute('alt')) ?? '').trim(),
      'Release cover has no title'
    ).not.toBe('');
  }
}

/** Everything step 2 says, cover titles included. */
export async function readMusicStepText(step: Locator): Promise<string> {
  const titles = await step
    .getByRole('listitem')
    .locator('img')
    .evaluateAll(images => images.map(image => image.getAttribute('alt')));
  return [await step.innerText(), ...titles].join('\n');
}

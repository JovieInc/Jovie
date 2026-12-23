/**
 * Kit artboard capture (JOV-17677): /app/library?kit=<id> reads a database the
 * secretless capture runs without, so the view's own KitArtboard renders over
 * the story's fixture kit at /renders/surfaces/library-kit-artboard
 * (lib/screen-cert/KitArtboardRenderFixture.tsx). The KIT_LIBRARY gate and the
 * loaders are proven by their tests; the capture shows what they hand the view.
 */
export const KIT_ARTBOARD_CAPTURE_ROUTE =
  '/renders/surfaces/library-kit-artboard';

const KIT_VIEW = 'apps/web/app/app/(shell)/library/kit-artboard';
const KIT_ARTBOARD_CAPTURE_FILES = new Set([
  '.github/scripts/pr-visual-kit-artboard.mjs',
  `${KIT_VIEW}/KitArtboard.stories.tsx`,
  `${KIT_VIEW}/KitArtboard.tsx`,
  `${KIT_VIEW}/KitArtboardView.tsx`,
  `${KIT_VIEW}/KitElementStrip.tsx`,
  `${KIT_VIEW}/kit-artboard-fixture.ts`,
  `${KIT_VIEW}/kit-artboard-review.ts`,
  'apps/web/lib/kits/kit-artboard.server.ts',
  'apps/web/lib/kits/kit-flag.ts',
  'apps/web/lib/kits/kit-library.server.ts',
  'apps/web/lib/screen-cert/KitArtboardRenderFixture.tsx',
]);

const LIBRARY_PAGE = 'apps/web/app/app/(shell)/library/page.tsx';

/**
 * Kit capture files, plus the shared Library loader when it ships together
 * with the kit view. Loader changes alone still route to their own captures.
 */
export function isKitArtboardCaptureFile(file, changedFiles = []) {
  return (
    KIT_ARTBOARD_CAPTURE_FILES.has(file) ||
    (file === LIBRARY_PAGE &&
      changedFiles.includes(`${KIT_VIEW}/KitArtboardView.tsx`))
  );
}

const FIXTURE_FRAMES = 4;

async function prepareKitArtboardCapture(page, timeout) {
  await page
    .getByRole('heading', { name: 'Spring retargeting kit' })
    .waitFor({ timeout });
  const frames = page
    .getByRole('list', { name: 'Artboard Frames' })
    .getByRole('button', { name: /^Shot at row/ });
  await frames.last().waitFor({ timeout });
  if ((await frames.count()) !== FIXTURE_FRAMES)
    throw new Error(`Expected ${FIXTURE_FRAMES} kit artboard frames`);
  await page
    .locator('img')
    .evaluateAll(images => Promise.all(images.map(image => image.decode())));
  return { state: 'library-kit-artboard', presentationOnly: true };
}

function hasKitArtboardCaptureState(observed) {
  return (
    observed?.state === 'library-kit-artboard' &&
    observed.presentationOnly === true
  );
}

export const KIT_ARTBOARD_FIXTURE = {
  route: KIT_ARTBOARD_CAPTURE_ROUTE,
  prepare: prepareKitArtboardCapture,
  hasState: hasKitArtboardCaptureState,
};

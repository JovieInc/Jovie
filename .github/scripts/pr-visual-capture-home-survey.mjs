const SHORT_VIEWPORT = { width: 615, height: 407 };

// Serialized into the page: keep this predicate independent of module state.
function isSubmitReachable(requireFocus = false) {
  const button = document.querySelector('[data-testid="pmf-survey-submit"]');
  const navigation = document.querySelector(
    '[data-testid="app-shell-mobile-bottom-surface"]'
  );
  const scroll = document.querySelector(
    '[data-testid="opportunity-inbox-scroll"]'
  );
  if (!button || !navigation || !scroll) return false;
  const box = button.getBoundingClientRect();
  const nav = navigation.getBoundingClientRect();
  const clip = scroll.getBoundingClientRect();
  const hit = document.elementFromPoint(
    box.x + box.width / 2,
    box.y + box.height / 2
  );
  return (
    box.width > 0 &&
    box.height > 0 &&
    box.top >= Math.max(0, clip.top) &&
    box.bottom <= Math.min(globalThis.innerHeight, clip.bottom) &&
    box.bottom < nav.top &&
    box.left >= Math.max(0, clip.left) &&
    box.right <= Math.min(globalThis.innerWidth, clip.right) &&
    hit !== null &&
    button.contains(hit) &&
    (!requireFocus || document.activeElement === button)
  );
}

/** Real shell, inbox scroll owner and survey controls; no database write. */
export async function prepareHomeSurveyCapture(page, timeout) {
  const originalViewport = page.viewportSize();
  const fixture = page.getByTestId('home-survey-render-fixture');
  const scroll = page.getByTestId('opportunity-inbox-scroll');
  const navigation = page.getByTestId('app-shell-mobile-bottom-surface');
  const answer = page.getByRole('radio', { name: 'Very Disappointed' });
  const send = page.getByRole('button', { name: 'Send answer' });
  await fixture.waitFor({ state: 'visible', timeout });
  await page.setViewportSize(SHORT_VIEWPORT);
  const frame = await fixture.boundingBox();
  if (
    !frame ||
    frame.x !== 0 ||
    frame.y !== 0 ||
    frame.width !== SHORT_VIEWPORT.width ||
    frame.height !== SHORT_VIEWPORT.height
  ) {
    throw new Error(
      'Home survey fixture must fill the app viewport without public chrome'
    );
  }
  await answer.click({ timeout });
  const [clip, nav, button] = await Promise.all([
    scroll.boundingBox(),
    navigation.boundingBox(),
    send.boundingBox(),
  ]);
  if (!clip || !nav || !button)
    throw new Error('Home survey scroll geometry is missing');
  const top = Math.max(0, clip.y) + 8;
  const bottom =
    Math.min(SHORT_VIEWPORT.height, clip.y + clip.height, nav.y) - 8;
  if (bottom - top < button.height)
    throw new Error('Home survey action cannot fit in the scroll viewport');
  const deltaY =
    button.y + button.height > bottom
      ? button.y + button.height - bottom
      : Math.min(0, button.y - top);
  // Target the real scroll owner, outside the optional textarea. A fixed wheel
  // distance can scroll this short form entirely past the visible viewport.
  await scroll.hover({ position: { x: 8, y: 24 }, timeout });
  if (deltaY !== 0) await page.mouse.wheel(0, deltaY);
  // A painted button outside the scroll owner's clip is not reachable.
  await page.waitForFunction(isSubmitReachable, false, { timeout });

  // Start at the selected radio and use native focus traversal, including the
  // optional field. Do not programmatically focus or click the submit button.
  await answer.click({ timeout });
  await page.keyboard.press('Tab');
  await page.waitForFunction(
    () =>
      document.activeElement?.matches(
        '[data-testid="pmf-survey-card"] textarea'
      ),
    undefined,
    { timeout }
  );
  await page.keyboard.press('Tab');
  await page.waitForFunction(isSubmitReachable, true, { timeout });
  await page.keyboard.press('Enter');
  await page.getByText('Thanks for answering', { exact: true }).waitFor({
    state: 'visible',
    timeout,
  });
  // Capture the due survey and reachable action at the caller's viewport.
  if (originalViewport) await page.setViewportSize(originalViewport);
  await page.reload({ waitUntil: 'domcontentloaded', timeout });
  await fixture.waitFor({ state: 'visible', timeout });
  await answer.click({ timeout });
  await send.scrollIntoViewIfNeeded({ timeout });
  return {
    state: 'home-survey-scroll-ready',
    testedViewport: SHORT_VIEWPORT,
    completedPresentation: true,
    keyboardCompletedPresentation: true,
    presentationOnly: true,
  };
}

export function hasHomeSurveyCaptureState(observed) {
  return (
    observed?.state === 'home-survey-scroll-ready' &&
    observed.testedViewport?.width === SHORT_VIEWPORT.width &&
    observed.testedViewport?.height === SHORT_VIEWPORT.height &&
    observed.completedPresentation === true &&
    observed.keyboardCompletedPresentation === true &&
    observed.presentationOnly === true
  );
}

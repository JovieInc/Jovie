const SHORT_VIEWPORT = { width: 615, height: 407 };

/** Real shell, inbox scroll owner and survey controls; no database write. */
export async function prepareHomeSurveyCapture(page, timeout) {
  const originalViewport = page.viewportSize();
  const fixture = page.getByTestId('home-survey-render-fixture');
  const survey = page.getByTestId('pmf-survey-card');
  const answer = page.getByRole('radio', { name: 'Very Disappointed' });
  const send = page.getByRole('button', { name: 'Send answer' });
  await fixture.waitFor({ state: 'visible', timeout });
  await page.setViewportSize(SHORT_VIEWPORT);
  await answer.click({ timeout });
  await survey.hover({ position: { x: 100, y: 100 }, timeout });
  await page.mouse.wheel(0, 200);
  // A painted button outside the scroll owner's clip is not reachable.
  await page.waitForFunction(
    () => {
      const button = document.querySelector(
        '[data-testid="pmf-survey-submit"]'
      );
      const navigation = document.querySelector(
        '[data-testid="app-shell-mobile-bottom-surface"]'
      );
      if (!button || !navigation) return false;
      const box = button.getBoundingClientRect();
      const nav = navigation.getBoundingClientRect();
      const hit = document.elementFromPoint(
        box.x + box.width / 2,
        box.y + box.height / 2
      );
      return (
        box.width > 0 &&
        box.height > 0 &&
        box.top >= 0 &&
        box.bottom < nav.top &&
        box.left >= 0 &&
        box.right <= window.innerWidth &&
        hit !== null &&
        button.contains(hit)
      );
    },
    undefined,
    { timeout }
  );
  await send.click({ timeout });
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
    presentationOnly: true,
  };
}

export function hasHomeSurveyCaptureState(observed) {
  return (
    observed?.state === 'home-survey-scroll-ready' &&
    observed.testedViewport?.width === SHORT_VIEWPORT.width &&
    observed.testedViewport?.height === SHORT_VIEWPORT.height &&
    observed.completedPresentation === true &&
    observed.presentationOnly === true
  );
}

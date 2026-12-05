import { FOUNDER_FUNNEL_CAPTURE_ROUTES } from './pr-visual-capture-surfaces.mjs';

const visible = locator => locator.filter({ visible: true }).first();

export async function prepareFounderFunnelCapture(
  page,
  route,
  timeout = 30_000
) {
  if (!FOUNDER_FUNNEL_CAPTURE_ROUTES.includes(route)) return null;
  const fixture = visible(page.getByTestId('founder-funnel-render-fixture'));
  await fixture.waitFor({ state: 'visible', timeout });
  const cockpit = fixture.getByTestId('hud-bottlenecks');

  if (route === FOUNDER_FUNNEL_CAPTURE_ROUTES[1]) {
    await visible(
      cockpit.getByText('No bottlenecks detected.', { exact: true })
    ).waitFor({ state: 'visible', timeout });
    const unknown = fixture.getByTestId('founder-funnel-chat-unknown');
    const state = unknown.getByTestId('chat-ops-data-card-state');
    await visible(state).waitFor({ state: 'visible', timeout });
    const box = await unknown.boundingBox();
    const viewport = page.viewportSize();
    if (!box || !viewport || box.y < 0 || box.y + box.height > viewport.height)
      throw new Error(
        'Unknown chat evidence is clipped outside the screenshot viewport'
      );

    if (
      (await state.getAttribute('data-state')) !== 'unknown' ||
      (await unknown.locator('[data-funnel-rate]').count()) > 0 ||
      (await unknown.getByText('3,255', { exact: true }).count()) > 0
    )
      throw new Error(
        'Unknown chat observations still present measured counts or rates'
      );
    return { state: 'founder-funnel-unknown', presentationOnly: true };
  }

  const growth = fixture.getByTestId('founder-funnel-growth');
  await visible(
    growth
      .getByTestId('founder-funnel-stage-paid')
      .getByText('Subscription reference', { exact: true })
  ).waitFor({ state: 'visible', timeout });
  await visible(
    cockpit.getByText('Signups without a claimed profile', { exact: true })
  ).waitFor({ state: 'visible', timeout });
  await visible(
    cockpit.getByText(/^25 accounts without a recorded owned claim/)
  ).waitFor({ state: 'visible', timeout });
  if (await cockpit.getByText(/users lost/).count())
    throw new Error('Cockpit called a cohort count gap lost users');

  const fresh = fixture.getByTestId('founder-funnel-chat-observed');
  await visible(fresh.getByText('· 75%', { exact: true })).waitFor({
    state: 'visible',
    timeout,
  });
  const rates = (await fresh.locator('[data-funnel-rate]').allTextContents())
    .map(text => text.trim())
    .filter(Boolean);
  if (rates.length !== 1 || rates[0] !== '· 75%')
    throw new Error(
      'Chat funnel renders a rate without comparable source evidence'
    );
  return {
    state: 'founder-funnel-observed',
    claimRate: '75%',
    observedRateCount: rates.length,
    presentationOnly: true,
  };
}

export function hasFounderFunnelCaptureState(route, observed) {
  if (!FOUNDER_FUNNEL_CAPTURE_ROUTES.includes(route)) return true;
  if (observed?.presentationOnly !== true) return false;
  if (route === FOUNDER_FUNNEL_CAPTURE_ROUTES[1])
    return observed.state === 'founder-funnel-unknown';
  return (
    observed.state === 'founder-funnel-observed' &&
    observed.claimRate === '75%' &&
    observed.observedRateCount === 1
  );
}

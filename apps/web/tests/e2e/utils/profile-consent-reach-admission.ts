import { expect, type Page, test } from '@playwright/test';
import { waitForSettledProfileLayout } from './profile-admission-layout';
import { installPublicRouteMocks } from './public-surface-helpers';

// JOVI-256 (JOV-17936): on the compact tablet profile (768-1179px) the open
// consent card is bottom-anchored. It may overlap the featured action at
// rest, but never traps it: the action scrolls, and keyboard focus lands,
// fully clear of the card while it is still open. The identity stays clear.
// At 900x1000 the frame insets the scroll region; at 900x700 it reaches the
// card, which is where an unreserved action would be trapped.
type Viewport = { width: number; height: number };
const TABLET: Viewport = { width: 900, height: 1000 };
const SHORT_TABLET: Viewport = { width: 900, height: 700 };
const SHORT_PROFILE = '&releases=none&events=empty&music=none';

type Box = { top: number; bottom: number; left: number; right: number };

async function openWithConsent(page: Page, viewport: Viewport, query = '') {
  await installPublicRouteMocks(page);
  await page.addInitScript(() => {
    localStorage.removeItem('jv_cc');
    localStorage.removeItem('jovie_tracking_consent');
  });
  await page.setExtraHTTPHeaders({
    'x-vercel-ip-country': 'DE',
    'x-vercel-ip-country-region': 'BE',
  });
  await page.context().addCookies([
    {
      name: 'jv_cc_required',
      value: '1',
      url: process.env.BASE_URL ?? 'http://localhost:3100',
      sameSite: 'Lax',
    },
  ]);
  await page.setViewportSize(viewport);
  await page.goto(
    `/renders/profile-admission?layout=public&state=claimed&consent=open${query}`,
    { waitUntil: 'domcontentloaded' }
  );
  await waitForSettledProfileLayout(page, 'compact');
  await expect(page.getByTestId('cookie-banner')).toBeVisible();
}

function featuredAction(page: Page) {
  return page
    .getByTestId('profile-pac')
    .locator('a, button')
    .filter({ visible: true })
    .last();
}

async function box(page: Page, selector: string): Promise<Box> {
  return page
    .locator(selector)
    .first()
    .evaluate(element => {
      const { top, bottom, left, right } = element.getBoundingClientRect();
      return { top, bottom, left, right };
    });
}

const overlaps = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

async function actionClearOfConsent(page: Page) {
  const action = await featuredAction(page).evaluate(element => {
    const { top, bottom, left, right } = element.getBoundingClientRect();
    return { top, bottom, left, right };
  });
  const banner = await box(page, '[data-testid="cookie-banner"]');
  return { clear: !overlaps(action, banner), action, banner };
}

export function registerProfileConsentReachTests() {
  for (const viewport of [TABLET, SHORT_TABLET]) {
    const size = `${viewport.width}x${viewport.height}`;
    for (const [label, query] of [
      ['normal', ''],
      ['short', SHORT_PROFILE],
    ] as const) {
      test(`tablet consent never traps the featured action on a ${label} profile at ${size} (JOVI-256)`, async ({
        page,
      }) => {
        await openWithConsent(page, viewport, query);
        const banner = await box(page, '[data-testid="cookie-banner"]');
        const name = await box(
          page,
          '[data-testid="profile-compact-surface"] h1'
        );
        expect(overlaps(name, banner), 'consent covers the identity').toBe(
          false
        );
        await page
          .getByTestId('profile-content-scroll')
          .evaluate(element => element.scrollTo({ top: element.scrollHeight }));
        const scrolled = await actionClearOfConsent(page);
        expect(scrolled.clear, JSON.stringify(scrolled)).toBe(true);
      });
    }

    test(`keyboard focus lands the featured action clear of open tablet consent at ${size} (JOVI-256)`, async ({
      page,
    }) => {
      await openWithConsent(page, viewport, SHORT_PROFILE);
      await featuredAction(page).focus();
      const focused = await actionClearOfConsent(page);
      expect(focused.clear, JSON.stringify(focused)).toBe(true);
    });
  }

  test('deliberate red: without the consent reserve, the card traps the action', async ({
    page,
  }) => {
    await openWithConsent(page, SHORT_TABLET, SHORT_PROFILE);
    await page.addStyleTag({
      content:
        '.profile-content-scroll-region { padding-bottom: 0 !important; scroll-padding-bottom: 0 !important; }',
    });
    await page
      .getByTestId('profile-content-scroll')
      .evaluate(element => element.scrollTo({ top: element.scrollHeight }));
    const scrolled = await actionClearOfConsent(page);
    expect(scrolled.clear, JSON.stringify(scrolled)).toBe(false);
  });
}

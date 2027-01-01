import { expect, type Page, test } from '@playwright/test';
import { waitForSettledProfile } from './profile-admission-layout';
import { certifyProfileModeHistory } from './profile-mode-history';
import { installPublicRouteMocks } from './public-surface-helpers';

const PROFILE = '/renders/profile-admission?layout=public&state=claimed';
const PHONE = { width: 390, height: 844 };

async function openPhoneProfile(page: Page, query = '') {
  await installPublicRouteMocks(page);
  await page.setViewportSize(PHONE);
  await page.goto(`${PROFILE}${query}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('profile-tab-panes')).toBeVisible();
  await expect(page.getByTestId('profile-compact-shell')).toHaveAttribute(
    'data-interactive-ready',
    'true'
  );
  await waitForSettledProfile(page);
}

const scrollRegion = (page: Page) => page.getByTestId('profile-content-scroll');
const pane = (page: Page) => page.getByTestId('profile-tab-panes');
const tabButton = (page: Page, name: string) =>
  page
    .getByTestId('profile-bottom-nav')
    .getByRole('button', { name, exact: true });

async function expectLit(page: Page, name: string) {
  await expect(tabButton(page, name)).toHaveAttribute('aria-current', 'page');
}

async function scrollTo(page: Page, top: number) {
  await scrollRegion(page).evaluate((element, y) => {
    element.scrollTo({ top: y, behavior: 'instant' });
  }, top);
}

async function scrollTop(page: Page) {
  return scrollRegion(page).evaluate(element => Math.round(element.scrollTop));
}

/** A real touch drag through the Chromium DevTools protocol (the profile lane is Chromium). */
async function swipe(
  page: Page,
  dx: number,
  { x, y = 600, steps = 12, stepMs = 20 }: Partial<Record<string, number>> = {}
) {
  const cdp = await page.context().newCDPSession(page);
  const startX = x ?? PHONE.width / 2 - dx / 2;
  const touch = (type: string, px?: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: px === undefined ? [] : [{ x: px, y }],
    });
  await touch('touchStart', startX);
  for (let step = 1; step <= steps; step += 1) {
    await touch('touchMove', startX + (dx * step) / steps);
    if (stepMs) await page.waitForTimeout(stepMs);
  }
  await touch('touchEnd');
  await cdp.detach();
}

async function expectPane(page: Page, tab: string) {
  await expect(pane(page)).toHaveAttribute('data-pane', tab);
  // The slide settles at rest; nothing is left mid-transform.
  await expect
    .poll(() =>
      pane(page).evaluate(
        element => (element.firstElementChild as HTMLElement).style.transform
      )
    )
    .toBe('');
}

/** JOV-17936, Tim 2026-12-24: Home is the top of the page; tabs swipe. */
export function registerProfileTabAdmissionTests() {
  for (const viewport of [PHONE, { width: 1440, height: 900 }]) {
    test(`profile mode history survives Home refresh at ${viewport.width}px`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize(viewport);
      await certifyProfileModeHistory(page, testInfo, 'unfazed');
    });
  }

  test.describe('phone profile tabs swipe', () => {
    test('Home follows the featured cover and swipes walk Music, Events and About', async ({
      page,
    }) => {
      await openPhoneProfile(page, '&artist=demo&rail=on&releases=forty');
      await expectLit(page, 'Home');
      const cover = page.getByTestId('profile-featured-shelf-cover');
      await scrollTo(page, 12);
      await expect(cover).toBeVisible();
      await expectLit(page, 'Home');
      await scrollTo(page, 500);
      await expectLit(page, 'Music');
      await scrollTo(page, 0);
      await expectLit(page, 'Home');

      await swipe(page, -200);
      await expectPane(page, 'tour');
      await expectLit(page, 'Events');
      expect(await scrollTop(page)).toBe(0);
      await expect(page.getByTestId('profile-header')).toBeInViewport();
      await swipe(page, -200);
      await expectPane(page, 'about');
      await swipe(page, -200);
      await expectPane(page, 'about');
      await swipe(page, 200);
      await expectPane(page, 'tour');
      await swipe(page, 200);
      await expectPane(page, 'listen');
      await expectLit(page, 'Music');
    });

    test('each tab keeps its place and a swipe from a song never opens it', async ({
      page,
    }) => {
      await openPhoneProfile(page);
      await scrollTo(page, 320);
      const keptScroll = await scrollTop(page);
      expect(keptScroll).toBeGreaterThan(0);
      const song = page
        .getByTestId('profile-tab-pane-listen')
        .locator('.profile-song-row')
        .first();
      await expect(song).toBeInViewport();
      const box = await song.boundingBox();
      expect(box, 'a release row is on screen').not.toBeNull();
      await swipe(page, -200, { y: (box?.y ?? 0) + (box?.height ?? 0) / 2 });
      await expectPane(page, 'tour');
      expect(new URL(page.url()).searchParams.get('mode')).toBe('tour');
      // The next pane rests below the 28px gap under the folded tabs.
      const strip = await page
        .locator('.profile-tab-strip')
        .evaluate(element => element.getBoundingClientRect().bottom);
      const paneTop = await page
        .getByTestId('profile-tab-pane-tour')
        .evaluate(element => element.getBoundingClientRect().top);
      expect(Math.abs(paneTop - strip - 28)).toBeLessThanOrEqual(2);

      await swipe(page, 200);
      await expectPane(page, 'listen');
      expect(await scrollTop(page)).toBe(keptScroll);
    });

    test('short drags spring back, flicks move one tab, and the screen edge is left alone', async ({
      page,
    }) => {
      await openPhoneProfile(page);
      await swipe(page, -60, { stepMs: 60 });
      await expectPane(page, 'listen');
      await swipe(page, -80, { steps: 3, stepMs: 0 });
      await expectPane(page, 'tour');
      await swipe(page, 200, { x: 4 });
      await expectPane(page, 'tour');
      await tabButton(page, 'About').click();
      await expectPane(page, 'about');
      await tabButton(page, 'Home').click();
      await expectPane(page, 'listen');
      await expectLit(page, 'Home');
      await expect.poll(() => scrollTop(page)).toBe(0);
    });

    test('a profile with no events goes straight from Music to About', async ({
      page,
    }) => {
      await openPhoneProfile(page, '&events=empty');
      await expect(tabButton(page, 'Events')).toHaveCount(0);
      await swipe(page, -200);
      await expectPane(page, 'about');
      await swipe(page, 200);
      await expectPane(page, 'listen');
    });

    test('reduced motion does not slide; arrows and tab links still work', async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openPhoneProfile(page);
      await swipe(page, -200);
      await expect(pane(page)).toHaveAttribute('data-pane', 'tour');
      expect(
        await pane(page).evaluate(
          element => (element.firstElementChild as HTMLElement).style.transition
        )
      ).toBe('none');
      await tabButton(page, 'Events').focus();
      await page.keyboard.press('ArrowRight');
      await expectPane(page, 'about');
      await expect(tabButton(page, 'About')).toBeFocused();
      await page.keyboard.press('ArrowLeft');
      await expectPane(page, 'tour');

      await openPhoneProfile(page, '&mode=listen');
      await expectPane(page, 'listen');
      await expectLit(page, 'Music');
    });
  });
}

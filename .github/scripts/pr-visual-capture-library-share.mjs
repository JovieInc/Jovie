/**
 * Work page row Share menu capture. The menu paints only while open, so the
 * Files screenshot cannot show it: this producer right-clicks a release on the
 * real LibrarySurface fixture, then walks Share → Smart Link → TikTok so the
 * screenshot holds the assets the row offers and TikTok's placements (Story
 * first), Tim's own example of the channel → placement path. The capture
 * fails when any open menu surface leaves the viewport, because a screenshot
 * of a clipped menu is not proof the menu works.
 * Opening menus is presentation only: no item is chosen, so nothing is copied
 * or sent. Every step carries a timeout, and each records itself so a capture
 * that stalls reports where. A phone has no hover, so narrow viewports open
 * each submenu with the keyboard, as a phone user's tap opens it without a
 * pointer resting on the row; wide viewports hover like a mouse user.
 */

import { markCaptureStep } from './pr-visual-capture-deadline.mjs';
import {
  lengthenPageStacks,
  notePageErrors,
} from './pr-visual-capture-page-errors.mjs';
import { LIBRARY_WORK_SHARE_CAPTURE_ROUTE } from './pr-visual-work-capture.mjs';

const visible = locator => locator.filter({ visible: true }).first();

const SHARE_PATH = ['Share', 'Smart Link', 'TikTok'];
const SHARE_PLACEMENT = 'Story';
/** Share → asset → channel → placement, as the menu labels them. */
export const LIBRARY_WORK_SHARE_MENU_PATH = Object.freeze([
  ...SHARE_PATH,
  SHARE_PLACEMENT,
]);
const FULL_PATH = LIBRARY_WORK_SHARE_MENU_PATH;
const SUBMENU_OPEN_MS = 2_000;
const PHONE_MAX_WIDTH = 640;

const menuItem = (page, label) =>
  visible(page.getByRole('menuitem', { name: label, exact: true }));

// A menu can dismiss without changing the URL. Sample the open path after the
// screenshot, without waiting for the menu to reappear or opening it again.
export async function assertWorkShareStillOpen(page, route) {
  if (route !== LIBRARY_WORK_SHARE_CAPTURE_ROUTE) return;
  const shown = await Promise.all(
    FULL_PATH.map(label => menuItem(page, label).isVisible())
  );
  if (!shown.every(Boolean))
    throw new Error('Share menu changed during screenshot');
}

export async function prepareLibraryWorkShare(page, surface, title, timeout) {
  const width = page.viewportSize?.()?.width ?? Infinity;
  const phone = width < PHONE_MAX_WIDTH;
  notePageErrors(page, `share capture ${width}px`);
  await lengthenPageStacks(page);
  markCaptureStep(page, `share:right-click:${title}`);
  await visible(surface.getByText(title, { exact: true })).click({
    button: 'right',
    timeout,
  });
  const item = label => menuItem(page, label);
  for (const [index, label] of SHARE_PATH.entries()) {
    const trigger = item(label);
    const opens = item(FULL_PATH[index + 1]);
    await trigger.waitFor({ state: 'visible', timeout });
    let opened = false;
    if (!phone) {
      markCaptureStep(page, `share:hover:${label}`);
      await trigger.hover({ timeout });
      opened = await opens
        .waitFor({ state: 'visible', timeout: SUBMENU_OPEN_MS })
        .then(() => true)
        .catch(() => false);
    }
    if (!opened) {
      // A locator press focuses and is timed, unlike page.keyboard.press,
      // which can wait forever on a stuck page.
      markCaptureStep(page, `share:arrow-right:${label}`);
      await trigger.press('ArrowRight', { timeout });
      await opens.waitFor({ state: 'visible', timeout });
    }
  }
  markCaptureStep(page, `share:reveal:${SHARE_PLACEMENT}`);
  await item(SHARE_PLACEMENT).scrollIntoViewIfNeeded({ timeout });
  markCaptureStep(page, 'share:on-screen');
  const offscreen = await page.evaluate(menuSurfacesOffscreen);
  if (offscreen.length > 0) {
    throw new Error(
      `share menu leaves the ${width}px viewport: ${offscreen.join(', ')}`
    );
  }
  return {
    state: 'library-work-share-menu',
    selectedWork: title,
    sharePath: FULL_PATH,
    presentationOnly: true,
  };
}

/** Runs in the page: open menu surfaces that cross a viewport edge. */
export function menuSurfacesOffscreen() {
  const width = document.documentElement.clientWidth;
  const surfaces = document.querySelectorAll(
    '[data-slot="common-dropdown-content"], [data-slot="common-dropdown-subcontent"]'
  );
  return [...surfaces]
    .map(surface => surface.getBoundingClientRect())
    .filter(box => box.width > 0 && (box.left < -1 || box.right > width + 1))
    .map(box => `${Math.round(box.left)}..${Math.round(box.right)}`);
}

export function hasLibraryWorkShareState(observed, title) {
  return (
    observed?.state === 'library-work-share-menu' &&
    observed.selectedWork === title &&
    FULL_PATH.every((label, index) => observed.sharePath?.[index] === label) &&
    observed.sharePath.length === FULL_PATH.length &&
    observed.presentationOnly === true
  );
}

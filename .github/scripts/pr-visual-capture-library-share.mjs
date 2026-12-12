/**
 * Work page row Share menu capture. The menu paints only while open, so the
 * Files screenshot cannot show it: this producer right-clicks a release on the
 * real LibrarySurface fixture, then walks Share → Smart Link → Instagram so
 * the screenshot holds the assets the row offers and Instagram's placements
 * (Story first). TikTok has no Story preset, so Instagram shows the full
 * channel → placement path.
 * Opening menus is presentation only: no item is chosen, so nothing is copied
 * or sent. Every step carries a timeout, and each records itself so a capture
 * that stalls reports where. A phone has no hover, so narrow viewports open
 * each submenu with the keyboard, as a phone user's tap opens it without a
 * pointer resting on the row; wide viewports hover like a mouse user.
 */

import { markCaptureStep } from './pr-visual-capture-deadline.mjs';

const visible = locator => locator.filter({ visible: true }).first();

const SHARE_PATH = ['Share', 'Smart Link', 'Instagram'];
const SHARE_PLACEMENT = 'Story';
/** Share → asset → channel → placement, as the menu labels them. */
export const LIBRARY_WORK_SHARE_MENU_PATH = Object.freeze([
  ...SHARE_PATH,
  SHARE_PLACEMENT,
]);
const FULL_PATH = LIBRARY_WORK_SHARE_MENU_PATH;
const SUBMENU_OPEN_MS = 2_000;
const PHONE_MAX_WIDTH = 640;
const PAGE_NOTES = 20;

/** Streams the page's errors to the job log while the menus open. */
function notePageErrors(page) {
  if (typeof page.on !== 'function') return;
  let noted = 0;
  const note = text => {
    if (noted++ < PAGE_NOTES) console.error(`[share capture] ${text}`);
  };
  page.on('console', message => {
    const type = message.type();
    if (type === 'error' || type === 'warning') {
      note(`${type}: ${message.text().slice(0, 300)}`);
    }
  });
  page.on('pageerror', error => note(`pageerror: ${error.message}`));
  page.on('crash', () => note('renderer crashed'));
}

export async function prepareLibraryWorkShare(page, surface, title, timeout) {
  notePageErrors(page);
  const phone = (page.viewportSize?.()?.width ?? Infinity) < PHONE_MAX_WIDTH;
  markCaptureStep(page, `share:right-click:${title}`);
  await visible(surface.getByText(title, { exact: true })).click({
    button: 'right',
    timeout,
  });
  const item = label =>
    visible(page.getByRole('menuitem', { name: label, exact: true }));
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
  return {
    state: 'library-work-share-menu',
    selectedWork: title,
    sharePath: FULL_PATH,
    presentationOnly: true,
  };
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

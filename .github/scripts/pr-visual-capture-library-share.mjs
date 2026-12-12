/**
 * Work page row Share menu capture. The menu paints only while open, so the
 * Files screenshot cannot show it: this producer right-clicks a release on the
 * real LibrarySurface fixture, then walks Share → Smart Link → Instagram so
 * the screenshot holds the assets the row offers and Instagram's placements
 * (Story first). TikTok has no Story preset, so Instagram shows the full
 * channel → placement path.
 * Opening menus is presentation only: no item is chosen, so nothing is copied
 * or sent.
 */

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

export async function prepareLibraryWorkShare(page, surface, title, timeout) {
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
    await trigger.hover({ timeout });
    const opened = await opens
      .waitFor({ state: 'visible', timeout: SUBMENU_OPEN_MS })
      .then(() => true)
      .catch(() => false);
    if (!opened) {
      // Pointer intent can miss on a touch viewport; the keyboard opens the
      // same submenu.
      await trigger.focus({ timeout });
      await page.keyboard.press('ArrowRight');
      await opens.waitFor({ state: 'visible', timeout });
    }
  }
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

import { expect, type Locator, type Page } from '@playwright/test';
import { waitForShellLayout } from './shell-navigation';

export async function checkWindow(
  page: Page,
  pinned: boolean,
  fullscreen: boolean
) {
  const toggle = page.getByTestId('electron-sidebar-toggle');
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute('aria-pressed')) !== String(pinned))
    await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', String(pinned));
  await page.evaluate(value => {
    document.documentElement.dataset.electronFullscreen = String(value);
  }, fullscreen);
  await toggle.focus();
  await waitForShellLayout(page);
  const panel = await page.locator('#main-content').boundingBox();
  const control = await toggle.boundingBox();
  const back = await page.getByTestId('electron-nav-back').boundingBox();
  const forward = await page.getByTestId('electron-nav-forward').boundingBox();
  if (!panel || !control || !back || !forward)
    throw new Error('Missing window controls');
  expect(panel.y).toBe(8);
  if (!pinned) expect(panel.x).toBe(8);
  expect(control.x).toBe(fullscreen ? 24 : 78);
  expect(control.width).toBe(28);
  expect(back.x).toBe(pinned ? panel.x + 16 : control.x + control.width + 10);
  for (const rect of [control, back, forward])
    expect(rect.y + rect.height / 2).toBeCloseTo(30, 0);
  if (!fullscreen) {
    const collisions = await page
      .locator(
        'a,button,input,textarea,select,summary,[role="button"],[tabindex]'
      )
      .evaluateAll(nodes =>
        nodes.flatMap(node => {
          if (!node.checkVisibility() || node.closest('[inert]')) return [];
          const { left, right, top, bottom, width, height } =
            node.getBoundingClientRect();
          const style = getComputedStyle(node);
          // Include the outside ring and offset even on controls without focus.
          const halo = Math.max(
            4,
            parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset)
          );
          return width &&
            height &&
            left - halo < 66 &&
            right + halo > 12 &&
            top - halo < 37 &&
            bottom + halo > 23
            ? [node.outerHTML.slice(0, 120)]
            : [];
        })
      );
    expect(collisions).toEqual([]);
  }
}

export async function checkPanelText(panel: Locator) {
  await expect(panel).toBeVisible();
  const insets = await panel.evaluate(root => {
    const box = root.getBoundingClientRect();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const edges: number[] = [];
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const element = text.parentElement;
      if (
        !text.textContent?.trim() ||
        !element?.checkVisibility() ||
        element.closest('svg,style,script,.sr-only,[inert],[aria-hidden=true]')
      )
        continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      for (const rect of range.getClientRects()) {
        const x = Math.min(
          rect.right - 1,
          Math.max(rect.left + 1, box.left + 1)
        );
        if (
          rect.height < 2 ||
          !element.contains(
            document.elementFromPoint(x, rect.top + rect.height / 2)
          )
        )
          continue;
        const visible = element.getBoundingClientRect();
        edges.push(
          Math.max(rect.left, visible.left) - box.left,
          box.right - Math.min(rect.right, visible.right)
        );
      }
    }
    return edges;
  });
  expect(insets.length).toBeGreaterThan(0);
  expect(Math.min(...insets)).toBeGreaterThanOrEqual(15.5);
}

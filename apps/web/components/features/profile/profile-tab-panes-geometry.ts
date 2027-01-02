import type { ProfilePrimaryTab } from './contracts';
import type { ProfileContentTab } from './nav/visible-profile-tabs';

export function paneIndexOf(
  tabs: readonly ProfileContentTab[],
  tab: ProfilePrimaryTab
): number {
  return Math.max(
    0,
    tabs.findIndex(candidate => candidate === tab)
  );
}

/** Press-photo strips and other sideways scrollers keep their own swipe. */
export function scrollsSideways(
  target: EventTarget | null,
  stop: Element
): boolean {
  for (
    let node = target instanceof Element ? target : null;
    node && node !== stop;
    node = node.parentElement
  ) {
    const { overflowX } = getComputedStyle(node);
    if (
      (overflowX === 'auto' || overflowX === 'scroll') &&
      node.scrollWidth > node.clientWidth + 1
    ) {
      return true;
    }
  }
  return false;
}

export function contentTop(element: HTMLElement, root: HTMLElement): number {
  const rootTop =
    root === document.scrollingElement ? 0 : root.getBoundingClientRect().top;
  return element.getBoundingClientRect().top - rootTop + root.scrollTop;
}

export function paneFoldScroll(track: HTMLElement, root: HTMLElement): number {
  const strip = root.querySelector<HTMLElement>('.profile-tab-strip');
  const stuck = strip
    ? (Number.parseFloat(getComputedStyle(strip).top) || 0) + strip.offsetHeight
    : 0;
  return Math.max(0, Math.round(contentTop(track, root) - stuck));
}

/**
 * The element that scrolls the panes: the profile scroll region, or the page
 * itself when large text puts the surface in natural flow.
 */
export function findScroller(track: HTMLElement): HTMLElement | null {
  for (let node = track.parentElement; node; node = node.parentElement) {
    if (node === document.body) break;
    const { overflowY } = getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
  }
  return document.scrollingElement as HTMLElement | null;
}

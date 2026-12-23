import type { Page } from '@playwright/test';

/** No text or icon inside a side panel may start closer than this to its edge. */
export const SIDE_PANEL_MIN_EDGE_INSET_PX = 16;

export interface SidePanelEdgeViolation {
  readonly kind: 'text' | 'icon';
  readonly label: string;
  readonly leftInset: number;
  readonly rightInset: number;
}

export interface SidePanelEdgeAudit {
  readonly panelWidth: number;
  readonly violations: readonly SidePanelEdgeViolation[];
}

/**
 * Measures every visible text run and icon in the open right rail against the
 * rail's left and right edges (JOV-17993). Returns null when no rail is open.
 */
export async function auditSidePanelEdges(
  page: Page
): Promise<SidePanelEdgeAudit | null> {
  return page.evaluate(minInset => {
    const panel = Array.from(
      document.querySelectorAll<HTMLElement>(
        '[data-testid="app-shell-right-rail"] aside[aria-hidden="false"]'
      )
    ).find(element => element.getBoundingClientRect().width > 40);
    if (!panel) return null;
    const bounds = panel.getBoundingClientRect();
    const scroller = Array.from(panel.querySelectorAll<HTMLElement>('*')).find(
      element =>
        element.scrollHeight > element.clientHeight &&
        getComputedStyle(element).overflowY !== 'visible'
    );
    const scrollbar = scroller
      ? scroller.offsetWidth - scroller.clientWidth
      : 0;
    const left = bounds.left + 1;
    const right = bounds.right - 1 - scrollbar;
    const violations: SidePanelEdgeViolation[] = [];
    const isShown = (element: Element) =>
      element.checkVisibility({
        opacityProperty: true,
        visibilityProperty: true,
      });
    const insideViewport = (rect: DOMRect) =>
      rect.width > 0 &&
      rect.height > 0 &&
      rect.bottom > bounds.top &&
      rect.top < bounds.bottom;
    // Truncated text overflows its box; measure what is actually painted.
    const clipRight = (element: Element, rectRight: number) => {
      let clipped = rectRight;
      for (
        let ancestor: Element | null = element;
        ancestor && ancestor !== panel;
        ancestor = ancestor.parentElement
      ) {
        if (getComputedStyle(ancestor).overflowX !== 'visible') {
          clipped = Math.min(clipped, ancestor.getBoundingClientRect().right);
        }
      }
      return clipped;
    };
    const record = (
      kind: 'text' | 'icon',
      label: string,
      rect: DOMRect,
      element: Element
    ) => {
      const leftInset = Math.round(rect.left - left);
      const rightInset = Math.round(right - clipRight(element, rect.right));
      if (leftInset < minInset - 0.5 || rightInset < minInset - 0.5) {
        violations.push({
          kind,
          label: label.slice(0, 60),
          leftInset,
          rightInset,
        });
      }
    };

    const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      const parent = node.parentElement;
      if (!text || !parent || !isShown(parent)) continue;
      if (parent.closest('.sr-only, [aria-hidden="true"] .sr-only')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of Array.from(range.getClientRects())) {
        if (insideViewport(rect)) record('text', text, rect, parent);
      }
    }

    for (const icon of Array.from(panel.querySelectorAll('svg, img'))) {
      if (icon.parentElement?.closest('svg')) continue;
      if (!isShown(icon)) continue;
      const rect = icon.getBoundingClientRect();
      if (!insideViewport(rect)) continue;
      const label =
        icon.getAttribute('aria-label') ??
        icon.getAttribute('alt') ??
        icon
          .getAttribute('class')
          ?.split(' ')
          .find(name => name.startsWith('lucide-')) ??
        icon.tagName.toLowerCase();
      record('icon', label, rect, icon);
    }

    return { panelWidth: Math.round(bounds.width), violations };
  }, SIDE_PANEL_MIN_EDGE_INSET_PX);
}

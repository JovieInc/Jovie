import type { Page } from '@playwright/test';

/**
 * The homepage claim bar's geometry, measured in a real browser (Tim,
 * 2026-11-29: "hows this make it to the homeapge on staging"). A hidden field
 * wrapped in a full-width div once took half the pill as empty space and
 * every DOM and screenshot gate passed. Here the pill's visible content must
 * fill its inner box edge to edge, every child box must hold something
 * visible, and the field and the action share one height.
 */
export type Box = { x: number; y: number; width: number; height: number };

export async function measureClaimBar(page: Page) {
  return page.getByTestId('homepage-claim-entry').evaluate(form => {
    const box = (element: Element): Box => {
      const rect = element.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    };
    const style = getComputedStyle(form);
    const visible = (element: Element) => {
      const rect = element.getBoundingClientRect();
      const css = getComputedStyle(element);
      return (
        rect.width > 1 &&
        rect.height > 1 &&
        css.visibility !== 'hidden' &&
        css.clipPath !== 'inset(50%)'
      );
    };
    const children = [...form.children].filter(visible);
    const field = form.querySelector('input[name="handle"]');
    const action = form.querySelector('button[type="submit"]');
    return {
      form: box(form),
      padding: {
        left: Number.parseFloat(style.paddingLeft),
        right: Number.parseFloat(style.paddingRight),
      },
      children: children.map(child => ({
        tag: child.tagName.toLowerCase(),
        box: box(child),
        // A child box with nothing painted in it is empty space in the pill.
        holdsContent:
          child.matches('input, button, span') ||
          [...child.querySelectorAll('input, button')].some(visible),
      })),
      field: field ? box(field) : null,
      action: action ? box(action) : null,
    };
  });
}

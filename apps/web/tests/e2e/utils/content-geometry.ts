import type { Page } from '@playwright/test';
import { measureLayoutShift } from './route-dom-layout-shift';

export async function contentGeometry(page: Page) {
  const findings = await page.evaluate(async () => {
    await document.fonts.ready;
    const root =
      document.querySelector('[role="alertdialog"], [role="dialog"]') ??
      document.querySelector('#storybook-root') ??
      document.body;
    const issues: string[] = [];
    const key = (node: Element): string => {
      if (node === root || !node.parentElement) return 'root';
      const index = Array.from(node.parentElement.children).indexOf(node);
      return `${key(node.parentElement)}/${node.localName}:${index}`;
    };
    function revealsText(node: HTMLElement) {
      const text = node.innerText.trim();
      const title = node.closest('[title]')?.getAttribute('title');
      const ids = node
        .closest('[aria-describedby]')
        ?.getAttribute('aria-describedby');
      return (
        title?.includes(text) ||
        ids
          ?.split(/\s+/)
          .some(id => document.getElementById(id)?.textContent?.includes(text))
      );
    }
    for (const parent of [root, ...root.querySelectorAll('*')]) {
      const bounds = parent.getBoundingClientRect();
      const siblings: DOMRect[] = [];
      for (const node of parent.children) {
        if (!(node instanceof HTMLElement)) continue;
        const rect = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        if (
          rect.width <= 1 ||
          rect.height <= 1 ||
          !node.checkVisibility({
            opacityProperty: true,
            visibilityProperty: true,
          })
        )
          continue;
        const scroll = /auto|scroll/.test(style.overflowX);
        const horizontal =
          node.clientWidth > 0 && node.scrollWidth > node.clientWidth + 1;
        const vertical =
          node.clientHeight > 0 &&
          node.scrollHeight > node.clientHeight + 1 &&
          /hidden|clip/.test(style.overflowY) &&
          Array.from(node.childNodes).some(
            child =>
              child.nodeType === Node.TEXT_NODE && child.textContent?.trim()
          );
        if (
          (horizontal || vertical) &&
          !scroll &&
          node.innerText.trim() &&
          !node.querySelector(':scope > .sr-only:only-of-type')
        ) {
          if (horizontal && style.overflowX === 'visible')
            issues.push(`overflow:${key(node)}`);
          else if (!revealsText(node)) issues.push(`clip:${key(node)}`);
        }
        if (rect.left < -1 || rect.right > innerWidth + 1)
          issues.push(`viewport:${key(node)}`);
        if (style.position === 'absolute' || style.position === 'fixed')
          continue;
        if (
          bounds.width &&
          (rect.left < bounds.left - 1 || rect.right > bounds.right + 1) &&
          !/auto|scroll/.test(getComputedStyle(parent).overflowX)
        )
          issues.push(`container:${key(node)}`);
        if (node.dataset.overlap === 'intentional') continue;
        if (
          siblings.some(
            other =>
              Math.min(rect.right, other.right) -
                Math.max(rect.left, other.left) >
                2 &&
              Math.min(rect.bottom, other.bottom) -
                Math.max(rect.top, other.top) >
                2
          )
        )
          issues.push(`overlap:${key(node)}`);
        siblings.push(rect);
      }
    }
    return issues;
  });
  if (await measureLayoutShift(page)) findings.push('layout-shift');
  return findings.sort();
}

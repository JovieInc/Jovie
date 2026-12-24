import type { Page } from '@playwright/test';

/**
 * Text-only scaling for auth layouts: every font size and line height under
 * [data-auth-shell] grows by `scale` while layout spacing stays fixed,
 * including pixel-based text tokens.
 */
export async function scaleAuthText(page: Page, scale: number) {
  await page.evaluate(scale => {
    const styles = [
      ...document.querySelectorAll<HTMLElement>('[data-auth-shell] *'),
    ].map(
      node =>
        [
          node,
          getComputedStyle(node).fontSize,
          getComputedStyle(node).lineHeight,
        ] as const
    );
    for (const [node, size, line] of styles) {
      node.style.fontSize = `${Number.parseFloat(size) * scale}px`;
      node.style.lineHeight = `${Number.parseFloat(line) * scale}px`;
    }
  }, scale);
}

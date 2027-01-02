/** Decorative embeds opted out of the marketing heading matrix (phone previews, etc.). */
export const MARKETING_HEADING_MATRIX_DECORATIVE_SELECTOR =
  '[data-marketing-heading-matrix-decorative]';

export function isIsolatedMarketingHeadingMatrixDecorativeHost(
  host: Element
): boolean {
  return (
    host.hasAttribute('inert') || host.getAttribute('aria-hidden') === 'true'
  );
}

/** Decorative opt-out applies only on an isolated marked host. */
export function isMarketingHeadingMatrixDecorative(element: Element): boolean {
  const host = element.closest(MARKETING_HEADING_MATRIX_DECORATIVE_SELECTOR);
  if (!host) return false;
  return isIsolatedMarketingHeadingMatrixDecorativeHost(host);
}

// Standalone browser function. Pass directly to page.evaluate after fonts load.
// Keep all runtime dependencies inside the function for cross-repo consumers.
export function measureHeadings() {
  const limits = { h1: 2, h2: 2, h3: 3, eyebrow: 1 } as const;
  const decorativeSelector = '[data-marketing-heading-matrix-decorative]';
  const eyebrow =
    '[data-eyebrow], .homepage-section-eyebrow, .ap-shell-eyebrow, .marketing-type-eyebrow';
  const results = [];
  const scope = document.querySelector('main') ?? document.body;
  for (const element of scope.querySelectorAll<HTMLElement>(
    `h1,h2,h3,${eyebrow}`
  )) {
    const decorativeHost = element.closest(decorativeSelector);
    if (
      decorativeHost &&
      (decorativeHost.hasAttribute('inert') ||
        decorativeHost.getAttribute('aria-hidden') === 'true')
    )
      continue;
    const box = element.getBoundingClientRect();
    if (!element.getClientRects().length || (box.width <= 1 && box.height <= 1))
      continue;
    const role = element.matches(eyebrow)
      ? 'eyebrow'
      : (element.localName as keyof typeof limits);
    const style = getComputedStyle(element);
    const leading =
      Number.parseFloat(style.lineHeight) ||
      Number.parseFloat(style.fontSize) * 1.2;
    const rows: { y: number; words: Map<number, string> }[] = [];
    const hidden = new Set<string>();
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let word = 0;
    let separated = true;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const value = node.textContent ?? '';
      const parent = node.parentElement;
      if (!parent) continue;
      const range = document.createRange();
      for (const match of value.matchAll(/\s+|\S+/gu)) {
        const token = match[0];
        if (!token.trim()) {
          separated = true;
          continue;
        }
        if (separated) word++;
        separated = false;
        range.setStart(node, match.index);
        range.setEnd(node, match.index + token.length);
        const rects = Array.from(range.getClientRects()).filter(
          r => r.width > 0 && r.height > 0
        );
        if (
          !rects.length ||
          !parent.checkVisibility({
            opacityProperty: true,
            visibilityProperty: true,
          })
        )
          hidden.add(token);
        const primaryRect = rects[0];
        for (const rect of rects) {
          const y = rect.top + rect.height / 2;
          // Tight display leading can put font metrics outside the ink box.
          // Use the row centre vertically and both edges horizontally.
          if (
            rect.left < -1 ||
            rect.right > innerWidth + 1 ||
            rect.left < box.left - 1 ||
            rect.right > box.right + 1 ||
            y > box.bottom + 1 ||
            y < box.top - 1
          )
            hidden.add(token);
          for (
            let ancestor: HTMLElement | null = parent;
            ancestor;
            ancestor = ancestor.parentElement
          ) {
            const css = getComputedStyle(ancestor);
            if (css.overflowX === 'visible' && css.overflowY === 'visible')
              continue;
            const clip = ancestor.getBoundingClientRect();
            if (
              (css.overflowX !== 'visible' &&
                (rect.left < clip.left - 1 || rect.right > clip.right + 1)) ||
              (css.overflowY !== 'visible' &&
                ancestor !== document.body &&
                ancestor !== document.documentElement &&
                (y < clip.top - 1 || y > clip.bottom + 1))
            )
              hidden.add(token);
          }
        }
        if (primaryRect) {
          const y = primaryRect.top + primaryRect.height / 2;
          let row = rows.find(r => Math.abs(r.y - y) < leading / 2);
          if (!row) {
            row = { y, words: new Map() };
            rows.push(row);
          }
          row.words.set(word, token);
        }
      }
    }
    rows.sort((a, b) => a.y - b.y);
    const lines = rows.map(r => Array.from(r.words.values()).join(' '));
    const issues: string[] = [];
    if (lines.length > limits[role]) issues.push('lines');
    if (hidden.size) issues.push('hidden');
    if (rows.length > 1 && rows.at(-1)?.words.size === 1) issues.push('widow');
    if (rows.length > 1 && !['balance', 'pretty'].includes(style.textWrapStyle))
      issues.push('balance');
    results.push({
      role,
      text: element.innerText.replace(/\s+/g, ' ').trim(),
      lines,
      hidden: [...hidden],
      issues,
    });
  }
  return results;
}

/** Inventory helper for matrix audits: headings inside decorative embeds only. */
export function listMarketingHeadingMatrixDecorativeHeadings(): Array<{
  role: string;
  text: string;
}> {
  const decorativeSelector = '[data-marketing-heading-matrix-decorative]';
  const scope = document.querySelector('main') ?? document.body;
  const rows: Array<{ role: string; text: string }> = [];
  for (const element of scope.querySelectorAll<HTMLElement>('h1,h2,h3')) {
    const decorativeHost = element.closest(decorativeSelector);
    if (
      !decorativeHost ||
      (!decorativeHost.hasAttribute('inert') &&
        decorativeHost.getAttribute('aria-hidden') !== 'true')
    )
      continue;
    rows.push({
      role: element.localName,
      text: element.innerText.replace(/\s+/g, ' ').trim(),
    });
  }
  return rows;
}

// Standalone browser function. Pass directly to page.evaluate after fonts load.
// Keep all runtime dependencies inside the function for cross-repo consumers.
export function measureHeadings() {
  const limits = { h1: 2, h2: 2, h3: 3, eyebrow: 1 } as const;
  const eyebrow =
    '[data-eyebrow], .homepage-section-eyebrow, .ap-shell-eyebrow, .marketing-type-eyebrow';
  const results = [];
  const scope = document.querySelector('main') ?? document.body;
  for (const element of scope.querySelectorAll<HTMLElement>(
    `h1,h2,h3,${eyebrow}`
  )) {
    if (element.closest('[inert], [aria-hidden="true"]')) continue;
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
          let row = rows.find(r => Math.abs(r.y - y) < leading / 2);
          if (!row) {
            row = { y, words: new Map() };
            rows.push(row);
          }
          row.words.set(word, (row.words.get(word) ?? '') + token);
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

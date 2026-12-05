import type { Page } from '@playwright/test';
import type { RouteDomFinding } from './route-dom-detector';

export function inspectPaintedOrphans(page: Page): Promise<RouteDomFinding[]> {
  return page.evaluate(() => {
    const root = document.querySelector('main') ?? document.body;
    const findings: RouteDomFinding[] = [];
    const inkContext = document.createElement('canvas').getContext('2d');
    const normalizedText = (value: string | null | undefined): string =>
      (value ?? '')
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/[\u201c\u201d]/g, '"')
        .replace(/\s+/g, ' ')
        .trim()
        .toLocaleLowerCase('en-US');
    const describe = (element: Element): string => {
      const testId = element.getAttribute('data-testid');
      if (testId)
        return `${element.tagName.toLowerCase()}[data-testid="${testId}"]`;
      if (element.id) return `${element.tagName.toLowerCase()}#${element.id}`;
      const siblings = Array.from(element.parentElement?.children ?? []).filter(
        candidate => candidate.tagName === element.tagName
      );
      const suffix =
        siblings.length > 1
          ? `:nth-of-type(${siblings.indexOf(element) + 1})`
          : '';
      return `${element.tagName.toLowerCase()}${suffix}`;
    };
    const isClipHidden = (element: Element): boolean => {
      // The sr-only recipe (1x1 box, clip:rect(0,0,0,0)) paints no ink and
      // neither do its descendants: a layout-rect check alone would audit
      // the clip-hidden compact slot at desktop widths as if it were on
      // screen (JOV-11623). Same visibility notion the heading check uses.
      for (
        let node: Element | null = element;
        node;
        node = node.parentElement
      ) {
        if (node instanceof HTMLElement) {
          const rect = node.getBoundingClientRect();
          if (rect.width > 1 || rect.height > 1) continue;
          const style = getComputedStyle(node);
          if (
            style.clip === 'rect(0px, 0px, 0px, 0px)' ||
            style.clipPath === 'inset(50%)'
          )
            return true;
        }
      }
      return false;
    };
    const isRendered = (element: Element): boolean => {
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const style = getComputedStyle(element);
      return (
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        style.visibility !== 'collapse' &&
        Number.parseFloat(style.opacity || '1') > 0 &&
        !isClipHidden(element)
      );
    };
    const visibleIn = (element: Element): boolean =>
      isRendered(element) &&
      !element.closest(
        '[data-dom-certification="ignore"], [aria-hidden="true"], [inert]'
      );

    // Line-break quality (ui.md): a single word alone on the last
    //    rendered line of a headline, lede, or CTA label is a design bug.
    const wordLines = (element: Element): string[][] => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const words: { word: string; top: number }[] = [];
      const range = document.createRange();
      const clipsOverflow = (overflow: string): boolean =>
        ['hidden', 'clip', 'auto', 'scroll'].includes(overflow);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement;
        if (!parent || !visibleIn(parent)) continue;

        let left = -Infinity;
        let right = Infinity;
        let top = -Infinity;
        let bottom = Infinity;
        let transparent = false;
        for (
          let ancestor: HTMLElement | null = parent;
          ancestor;
          ancestor = ancestor.parentElement
        ) {
          const style = getComputedStyle(ancestor);
          if (style.opacity === '0') {
            transparent = true;
            break;
          }
          // The page viewport scrolls over the document; it must not
          // filter out headings further down the page.
          if (ancestor === document.scrollingElement) continue;
          const clamp = Number.parseInt(
            style.getPropertyValue('-webkit-line-clamp'),
            10
          );
          const clipsX = clipsOverflow(style.overflowX);
          const clipsY = clipsOverflow(style.overflowY) || clamp > 0;
          if (!clipsX && !clipsY) continue;
          const box = ancestor.getBoundingClientRect();
          if (clipsX) {
            const edge = box.left + ancestor.clientLeft;
            left = Math.max(left, edge);
            right = Math.min(right, edge + ancestor.clientWidth);
          }
          if (clipsY) {
            const edge = box.top + ancestor.clientTop;
            top = Math.max(top, edge);
            bottom = Math.min(bottom, edge + ancestor.clientHeight);
          }
        }

        if (transparent) continue;
        const textStyle = getComputedStyle(parent);
        const measureInk =
          inkContext && (top !== -Infinity || bottom !== Infinity)
            ? inkContext
            : null;
        if (measureInk) {
          measureInk.font = `${textStyle.fontStyle} ${textStyle.fontWeight} ${textStyle.fontSize} ${textStyle.fontFamily}`;
        }
        const text = node.textContent ?? '';
        for (const match of text.matchAll(/\S+/g)) {
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
          for (const rect of range.getClientRects()) {
            let inkTop = rect.top;
            let inkBottom = rect.bottom;
            if (measureInk) {
              const word =
                textStyle.textTransform === 'uppercase'
                  ? match[0].toLocaleUpperCase()
                  : match[0];
              const ink = measureInk.measureText(word);
              const baseline = rect.top + ink.fontBoundingBoxAscent;
              inkTop = baseline - ink.actualBoundingBoxAscent;
              inkBottom = baseline + ink.actualBoundingBoxDescent;
            }
            if (
              Math.min(rect.right, right) > Math.max(rect.left, left) &&
              Math.min(inkBottom, bottom) > Math.max(inkTop, top)
            ) {
              words.push({ word: match[0], top: Math.round(rect.top) });
            }
          }
        }
      }
      const lines: string[][] = [];
      let lineTop: number | null = null;
      for (const { word, top } of words) {
        if (lineTop === null || Math.abs(top - lineTop) > 4) {
          lines.push([]);
          lineTop = top;
        }
        lines[lines.length - 1]?.push(word);
      }
      return lines;
    };
    const lineBreakTargets = Array.from(
      root.querySelectorAll(
        'h1, h2, h3, [data-lede], section > p:first-of-type, a[href], button'
      )
    ).filter(
      element =>
        visibleIn(element) &&
        !element.closest('nav, footer, [role="dialog"], form') &&
        normalizedText(element.textContent).split(' ').length >= 3
    );
    for (const element of lineBreakTargets) {
      const lines = wordLines(element);
      const last = lines.at(-1);
      if (lines.length < 2 || !last || last.length !== 1) continue;
      findings.push({
        kind: 'orphaned-line',
        message: `A single word ("${last[0]}") sits alone on the last line.`,
        elements: [describe(element)],
        measurements: { lines: lines.length },
      });
    }
    return findings;
  });
}

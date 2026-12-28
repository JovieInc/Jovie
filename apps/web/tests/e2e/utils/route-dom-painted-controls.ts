import type { PaintedKit } from './route-dom-painted-kit';
import type { PaintedSurface } from './route-dom-painted-rules';

/** Painted rules on controls and structure. Runs in the page: no imports. */
export function collectControlRules(
  kit: PaintedKit,
  surface: PaintedSurface
): void {
  const {
    limits,
    px,
    round,
    add,
    paint,
    visible,
    PRODUCT_SHOT,
    root,
    all,
    inkBox,
  } = kit;

  // 1. Controls, as drawn. A face is a fill or a border the label sits in.
  const primaries: Element[] = [];
  for (const control of all) {
    if (!control.matches('button,a[href],[role="button"]')) continue;
    if (control.closest('table,[role="menu"],[role="listbox"]')) continue;
    // The face can be the control itself or a single wrapping child.
    const face = [control, ...Array.from(control.children)].find(element => {
      const style = getComputedStyle(element);
      return (
        paint(style.backgroundColor).a > 0.04 ||
        (px(style.borderTopWidth) > 0 &&
          px(style.borderLeftWidth) > 0 &&
          paint(style.borderTopColor).a > 0.04)
      );
    });
    if (!face) continue;
    const box = face.getBoundingClientRect();
    const label = inkBox(face);
    if (!label) continue;
    // A product shot may be scaled as one picture, so measure layout pixels.
    const scale =
      face instanceof HTMLElement ? box.height / (face.offsetHeight || 1) : 1;
    const style = getComputedStyle(face);
    const size = px(style.fontSize);
    const lineHeight = px(style.lineHeight) || size * 1.5;
    const pill = px(style.borderTopLeftRadius) >= box.height / scale / 2 - 1;
    // Cards and rows are links too: only a one-line pill is a button face.
    if (!pill || label.height / scale > lineHeight * 1.6 || size > 20) continue;
    const inline =
      Math.min(label.left - box.left, box.right - label.right) / scale;
    const height = box.height / scale;
    const block = (height - size) / 2;
    const full = Math.abs(height - limits.controlHeightMax) < 1.5;
    if (
      box.width > box.height * 1.4 &&
      (block > inline * limits.controlInsetRatioMax ||
        (full && inline < limits.controlSideMin - 1))
    ) {
      add(
        'control-inset',
        `The label has ${round(block)}px above and below it and only ${round(inline)}px at its sides.`,
        [control],
        {
          blockPx: round(block),
          inlinePx: round(inline),
          heightPx: round(height),
          textPx: size,
        },
        `${Math.round(height)}x${Math.round(inline)}`
      );
    }
    if (
      height > limits.controlHeightMax + 1 &&
      !control.closest(PRODUCT_SHOT)
    ) {
      add(
        'control-height',
        `A control is ${round(height)}px tall; the rule is ${limits.controlHeightMax}px.`,
        [control],
        { heightPx: round(height) }
      );
    }
    const fill = paint(style.backgroundColor);
    if (
      fill.a > 0.9 &&
      fill.l > 0.85 &&
      fill.c < 0.03 &&
      root.contains(control)
    ) {
      primaries.push(control);
    }
  }
  for (const section of Array.from(root.querySelectorAll('section'))) {
    const own = primaries.filter(
      control =>
        control.closest('section') === section && !control.closest(PRODUCT_SHOT)
    );
    const labels = new Set(own.map(control => control.textContent?.trim()));
    if (labels.size > 1) {
      add(
        'two-primary-actions',
        'One section shows more than one white button.',
        own
      );
    }
  }

  // 2. Presses darken, never scale (Tim, 2026-12-27). Read from the live
  //    stylesheet, so tokens, utilities and page CSS are all covered.
  const pressed = new Map<string, Element[]>();
  const scanRules = (rules: CSSRuleList, parent: string): void => {
    for (const rule of Array.from(rules)) {
      const selector =
        rule instanceof CSSStyleRule
          ? parent
            ? rule.selectorText.replaceAll('&', `:is(${parent})`)
            : rule.selectorText
          : parent;
      const style = (rule as CSSStyleRule).style as
        | CSSStyleDeclaration
        | undefined;
      if (style && selector.includes(':active')) {
        const value = `${style.getPropertyValue('scale')} ${style.getPropertyValue('transform')} ${style.getPropertyValue('--tw-scale-x')}`;
        const scales =
          /scale3?d?[xy]?\(/i.test(value) ||
          (style.getPropertyValue('scale').trim() !== '' &&
            !/^(?:none|1|100%|1 1)$/.test(
              style.getPropertyValue('scale').trim()
            ));
        if (scales) pressed.set(selector, []);
      }
      const nested = (rule as CSSGroupingRule).cssRules;
      if (nested?.length) scanRules(nested, selector);
    }
  };
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      scanRules(sheet.cssRules, '');
    } catch {
      // A cross-origin sheet cannot be read and carries none of our presses.
    }
  }
  for (const [selector, held] of pressed) {
    try {
      const resting = selector.replace(/:active(?![\w-])/g, ':not(#\\ )');
      held.push(
        ...Array.from(document.querySelectorAll(resting)).filter(visible)
      );
    } catch {
      // A selector the engine cannot re-parse without :active matches nothing.
    }
    // One finding per rule in the stylesheet: the rule is the cause.
    if (held[0]) {
      add(
        'press-scale',
        'Pressing this control changes its size. Presses only darken.',
        [held[0]],
        { controls: held.length },
        selector
      );
    }
  }

  // 5. Covers keep their own shape.
  for (const image of all) {
    if (!(image instanceof HTMLImageElement) || !image.naturalWidth) continue;
    const named = `${image.alt} ${image.currentSrc} ${image.className}`;
    const art =
      image.closest('[data-artwork]') !== null ||
      /artwork|album|cover art|i\.scdn\.co|mzstatic/i.test(named);
    if (!art || getComputedStyle(image).objectFit !== 'cover') continue;
    const box = image.getBoundingClientRect();
    const drift = Math.abs(
      box.width / box.height / (image.naturalWidth / image.naturalHeight) - 1
    );
    if (drift > limits.artAspectDrift) {
      add('cropped-art', 'A cover is cropped.', [image], {
        drift: round(drift),
      });
    }
  }

  // 6. Structure: one shared header, no two columns of words.
  const headers = all.filter(
    element =>
      element.matches('header') &&
      element.querySelector('nav,a[href="/"]') &&
      element.querySelectorAll('a[href]').length > 1
  );
  for (const extra of headers.filter(
    element =>
      element.closest('main') !== null &&
      !element.closest(PRODUCT_SHOT) &&
      headers.some(other => other !== element)
  )) {
    add(
      'extra-page-header',
      'The page draws a second site header of its own.',
      [extra]
    );
  }
  if (window.innerWidth >= 1024) {
    const media =
      'img,picture,video,svg,canvas,figure,form,input,table,button,[data-product-shot]';
    for (const section of Array.from(root.querySelectorAll('section'))) {
      if (!visible(section) || section.closest(PRODUCT_SHOT)) continue;
      for (const grid of [
        section,
        ...Array.from(section.querySelectorAll('div')),
      ]) {
        const cells = Array.from(grid.children).filter(visible);
        if (cells.length !== 2) continue;
        const [a, b] = cells as [Element, Element];
        const left = a.getBoundingClientRect();
        const right = b.getBoundingClientRect();
        if (
          right.left < left.right - 1 ||
          Math.min(left.bottom, right.bottom) - Math.max(left.top, right.top) <
            24
        )
          continue;
        const words = (element: Element): number =>
          (element.textContent ?? '').trim().split(/\s+/).length;
        if (
          words(a) < 6 ||
          words(b) < 6 ||
          a.matches(media) ||
          b.matches(media)
        )
          continue;
        if (a.querySelector(media) || b.querySelector(media)) continue;
        if (left.width < 200 || right.width < 200) continue;
        add('text-columns', 'Two columns of words sit side by side.', [a, b]);
        break;
      }
    }
  }

  // 7. Tables: one row height everywhere.
  if (surface === 'app' && window.innerWidth >= 768) {
    const rows = all.filter(
      row =>
        row.matches('tbody tr,[role="rowgroup"] [role="row"]') &&
        row.querySelector('td,[role="cell"],[role="gridcell"]') &&
        !row.matches('[aria-hidden="true"]')
    );
    const tables = new Map<
      Element,
      { row: Element; height: number; count: number }
    >();
    for (const row of rows) {
      const height = row.getBoundingClientRect().height;
      if (Math.abs(height - limits.tableRowPx) <= 1) continue;
      const table = row.closest('table,[role="table"],[role="grid"]') ?? row;
      const known = tables.get(table);
      if (known) known.count += 1;
      else tables.set(table, { row, height, count: 1 });
    }
    for (const { row, height, count } of tables.values()) {
      add(
        'table-row-height',
        `Rows are ${round(height)}px; every table row is ${limits.tableRowPx}px.`,
        [row],
        { rowPx: round(height), rows: count }
      );
    }
  }
}

import type { Page } from '@playwright/test';

/**
 * Painted design rules. Source checks read class names; these read what the
 * browser drew, so a rule holds whatever file, primitive or token the break
 * came through (JOV-18371). Every kind has a planted break and a clean neighbour in
 * tests/product-screenshots/route-dom-painted-rules-fixtures.ts (a missing one
 * is a type error), and scripts/anti-slop/rulebook.config.json maps every kind
 * to the rules it proves.
 *
 * Numbers live here once. Change a rule here, never in a route.
 */
export const PAINTED_RULES = {
  /** Space above and below a label stays under this share of the side space. */
  controlInsetRatioMax: 0.8,
  /** Tallest visible control face, public pages and app (DETAILS.md). */
  controlHeightMax: 32,
  /** Smallest text anywhere (TASTE 9, ASR-005). */
  minTextPx: 12,
  /** OKLCH chroma, after opacity, above which ink or paint reads as a colour. */
  chroma: 0.07,
  /** A coloured block larger than this on both sides is a fill, not a mark. */
  fillMinSidePx: 24,
  /** Hues further apart than this are two accents. */
  hueGapDeg: 32,
  /** A straight rule longer than this must fade at both ends (TASTE 13). */
  dividerMinPx: 240,
  /** Every data table row (Tim, 2026-12-25). */
  tableRowPx: 40,
  /** Covers may be scaled, never cropped (DESIGN.md lock 1). */
  artAspectDrift: 0.03,
} as const;

export const PAINTED_RULE_KINDS = [
  'control-inset',
  'control-height',
  'press-scale',
  'small-text',
  'off-font',
  'uppercase-label',
  'accent-text',
  'accent-fill',
  'two-hue-gradient',
  'mixed-accents',
  'hard-divider',
  'bevel',
  'cropped-art',
  'extra-page-header',
  'two-primary-actions',
  'text-columns',
  'table-row-height',
] as const;
export type PaintedRuleKind = (typeof PAINTED_RULE_KINDS)[number];

/** `app` adds the table rules; public pages set tables as prose. */
export type PaintedSurface = 'marketing' | 'public-profile' | 'app';

export interface PaintedRuleFinding {
  readonly kind: PaintedRuleKind;
  readonly message: string;
  readonly elements: readonly string[];
  /** Names the shared cause, so one primitive's break is one debt, not many. */
  readonly signature?: string;
  readonly measurements?: Readonly<Record<string, number>>;
}

/** Runs in the page: no imports, no closures. */
export function collectPaintedRuleFindings({
  limits,
  surface,
}: {
  readonly limits: typeof PAINTED_RULES;
  readonly surface: PaintedSurface;
}): PaintedRuleFinding[] {
  type Paint = { l: number; c: number; h: number; a: number };
  const findings: PaintedRuleFinding[] = [];
  const px = (value: string): number => Number.parseFloat(value) || 0;
  const round = (value: number): number => Math.round(value * 100) / 100;
  const describe = (element: Element): string => {
    const id = element.getAttribute('data-testid') ?? element.id;
    const text = (element.textContent ?? '').replace(/\s+/g, ' ').trim();
    return `${element.tagName.toLowerCase()}${id ? `#${id}` : ''}${text ? ` "${text.slice(0, 40)}"` : ''}`;
  };
  const add = (
    kind: PaintedRuleKind,
    message: string,
    elements: Element[],
    measurements?: Record<string, number>,
    signature?: string
  ) => {
    findings.push({
      kind,
      message,
      elements: elements.map(describe),
      ...(signature ? { signature } : {}),
      ...(measurements ? { measurements } : {}),
    });
  };

  // Any CSS colour to OKLCH through the browser's own parser.
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const ink = canvas.getContext('2d', { willReadFrequently: true });
  const seen = new Map<string, Paint>();
  const paint = (css: string): Paint => {
    const known = seen.get(css);
    if (known) return known;
    let out: Paint = { l: 0, c: 0, h: 0, a: 0 };
    if (ink) {
      ink.clearRect(0, 0, 1, 1);
      ink.fillStyle = 'rgba(0,0,0,0)';
      ink.fillStyle = css;
      ink.fillRect(0, 0, 1, 1);
      const [r = 0, g = 0, b = 0, a = 0] = ink.getImageData(0, 0, 1, 1).data;
      const lin = [r, g, b].map(v => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      const [R = 0, G = 0, B = 0] = lin;
      const L = Math.cbrt(0.4122 * R + 0.5363 * G + 0.0515 * B);
      const M = Math.cbrt(0.2119 * R + 0.6807 * G + 0.1074 * B);
      const S = Math.cbrt(0.0883 * R + 0.2817 * G + 0.63 * B);
      const A = 1.978 * L - 2.4286 * M + 0.4506 * S;
      const C = 0.0259 * L + 0.7828 * M - 0.8087 * S;
      out = {
        l: 0.2105 * L + 0.7936 * M - 0.0041 * S,
        c: a < 8 ? 0 : Math.hypot(A, C),
        h: ((Math.atan2(C, A) * 180) / Math.PI + 360) % 360,
        a: a / 255,
      };
    }
    seen.set(css, out);
    return out;
  };
  const hueGap = (a: number, b: number): number => {
    const d = Math.abs(a - b) % 360;
    return Math.min(d, 360 - d);
  };
  const coloured = (p: Paint, opacity = 1): boolean =>
    p.c * p.a * opacity > limits.chroma;
  const COLOUR = /(?:rgba?|oklch|oklab|lab|lch|color|hsla?)\([^()]*\)/g;
  /** One entry per background layer: a neutral scrim over a glow is two. */
  const gradients = (
    image: string,
    opacity: number
  ): { linear: boolean; tinted: Paint[]; stops: Paint[] }[] =>
    image
      .split(/,\s*(?=(?:repeating-)?(?:linear|radial|conic)-gradient)/)
      .map(layer => {
        const colours = (layer.match(COLOUR) ?? []).map(paint);
        return {
          linear: layer.includes('linear-gradient'),
          // Two faint hues still make a two-hue gradient.
          tinted: colours.filter(stop => coloured(stop, opacity * 2)),
          stops: colours.filter(stop => coloured(stop, opacity)),
        };
      });

  const visible = (element: Element): boolean => {
    const rect = element.getBoundingClientRect();
    return (
      rect.width > 1 &&
      // A hairline is one pixel tall or less.
      rect.height >= 0.5 &&
      element.checkVisibility({
        opacityProperty: true,
        visibilityProperty: true,
      })
    );
  };
  // Art, brand marks and charts carry their own colour; status and entity
  // chips are the two places the rules allow coloured ink.
  const COLOUR_EXEMPT =
    'svg,picture,video,canvas,iframe,nextjs-portal,[data-entity],[data-entity-kind],[data-provider],[data-status],[data-tone],[role="status"],[role="alert"]';
  const PRODUCT_SHOT =
    'figure,[data-product-shot],[data-marketing-shot],[data-device]';
  const root = document.querySelector('main') ?? document.body;
  const all = Array.from(document.body.querySelectorAll('*')).filter(
    element =>
      !element.closest('nextjs-portal,vercel-live-feedback') && visible(element)
  );

  /** First painted line of an element's own text, with its font size. */
  const ownText = (element: Element): Text[] =>
    Array.from(element.childNodes).filter(
      (node): node is Text =>
        node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim())
    );
  const inkBox = (element: Element): DOMRect | null => {
    const range = document.createRange();
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let first: Text | null = null;
    let last: Text | null = null;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node as Text;
      if (!text.data.trim() || !text.parentElement) continue;
      if (!visible(text.parentElement)) continue;
      first ??= text;
      last = text;
    }
    if (!first || !last) return null;
    range.setStart(first, 0);
    range.setEnd(last, last.data.length);
    return range.getBoundingClientRect();
  };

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
    if (
      box.width > box.height * 1.4 &&
      block > inline * limits.controlInsetRatioMax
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

  // 3. Ink: size, face, case and colour of every painted text run.
  const accents = new Map<number, Element>();
  const noteAccent = (hue: number, element: Element): void => {
    if (!root.contains(element)) return;
    // Greens, ambers and reds are status, judged apart from the page accent.
    if (hue < 200) return;
    for (const known of accents.keys()) {
      if (hueGap(known, hue) <= limits.hueGapDeg) return;
    }
    accents.set(hue, element);
  };
  for (const element of all) {
    const style = getComputedStyle(element);
    const texts = ownText(element);
    if (texts.length > 0 && element.closest('svg') === null) {
      const text = texts.map(node => node.data.trim()).join(' ');
      const size = px(style.fontSize);
      if (size < limits.minTextPx - 0.05) {
        add(
          'small-text',
          `Text is ${round(size)}px; the smallest size is ${limits.minTextPx}px.`,
          [element],
          { textPx: round(size) }
        );
      }
      const family = (style.fontFamily.split(',')[0] ?? '')
        .replace(/["']/g, '')
        .trim();
      if (
        !/inter|satoshi|mono|menlo|sfmono|system-ui|-apple-system|ui-/i.test(
          family
        )
      ) {
        add('off-font', `Text is set in ${family}.`, [element]);
      }
      if (style.textTransform === 'uppercase' && /[a-z]{3}/.test(text)) {
        add('uppercase-label', 'A label is forced to capitals.', [element]);
      }
      const colour = paint(style.color);
      if (coloured(colour) && !element.closest(COLOUR_EXEMPT)) {
        add(
          'accent-text',
          'Text is coloured. Colour belongs on marks, not words.',
          [element],
          { chroma: round(colour.c), hue: Math.round(colour.h) }
        );
      }
    }

    // 4. Paint: fills, gradients, bevels and dividers, pseudo-elements too.
    const rect = element.getBoundingClientRect();
    const exempt =
      element.closest(COLOUR_EXEMPT) !== null || element.matches('img');
    if (!exempt) {
      for (const pseudo of ['', '::before', '::after'] as const) {
        const layer = pseudo ? getComputedStyle(element, pseudo) : style;
        if (pseudo && (layer.content === 'none' || layer.content === 'normal'))
          continue;
        const width = pseudo ? px(layer.width) : rect.width;
        const height = pseudo ? px(layer.height) : rect.height;
        const opacity = Number(layer.opacity);
        const flat = paint(layer.backgroundColor);
        const layers = gradients(layer.backgroundImage, opacity);
        const stops = layers.flatMap(entry => entry.stops);
        const large =
          width > limits.fillMinSidePx && height > limits.fillMinSidePx;
        const linear = layers.some(
          entry => entry.linear && entry.stops.length > 0
        );
        if (large && (coloured(flat, opacity) || linear)) {
          add(
            'accent-fill',
            'A block is filled with colour. Colour arrives as an edge, a mark or a glow.',
            [element],
            { widthPx: round(width), heightPx: round(height) }
          );
        }
        const two = layers.some(({ tinted: own }) =>
          own.some(a => own.some(b => hueGap(a.h, b.h) > limits.hueGapDeg))
        );
        if (large && two) {
          add('two-hue-gradient', 'A gradient runs between two hues.', [
            element,
          ]);
        }
        for (const stop of [flat, ...stops])
          if (coloured(stop, opacity)) noteAccent(stop.h, element);
        if (/inset/.test(layer.boxShadow)) {
          const lit = layer.boxShadow.split(/,(?![^(]*\))/).some(shadow => {
            if (!shadow.includes('inset')) return false;
            const colour = paint(
              (shadow.match(/(?:rgba?|oklch|oklab|lab|color)\([^()]*\)/) ?? [
                'transparent',
              ])[0]
            );
            const lengths = (
              shadow.replace(/\([^()]*\)/g, '').match(/-?[\d.]+px/g) ?? []
            ).map(px);
            return (
              colour.a > 0.05 &&
              colour.l > 0.6 &&
              Math.abs(lengths[1] ?? 0) >= 0.5
            );
          });
          if (lit)
            add('bevel', 'A lit inner edge makes this look raised.', [element]);
        }
      }
      const border = paint(style.borderTopColor);
      if (px(style.borderTopWidth) > 0 && coloured(border))
        noteAccent(border.h, element);
    }
    if (
      rect.width >= limits.dividerMinPx &&
      !element.closest('table,[role="table"],[role="grid"],header')
    ) {
      const side = (name: 'Top' | 'Bottom' | 'Left' | 'Right'): boolean => {
        const key = name.toLowerCase();
        return (
          px(style.getPropertyValue(`border-${key}-width`)) > 0 &&
          style.getPropertyValue(`border-${key}-style`) !== 'none' &&
          paint(style.getPropertyValue(`border-${key}-color`)).a > 0.03
        );
      };
      const ruled =
        (side('Top') || side('Bottom')) && !side('Left') && !side('Right');
      const hairline =
        rect.height <= 1.6 &&
        paint(style.backgroundColor).a > 0.03 &&
        style.backgroundImage === 'none';
      const faded =
        style.maskImage !== 'none' || style.borderImageSource !== 'none';
      if ((ruled || hairline) && !faded) {
        add(
          'hard-divider',
          'A straight line ends abruptly. A needed line fades out at both ends.',
          [element],
          { widthPx: round(rect.width) }
        );
      }
    }
  }
  if (accents.size > 1) {
    add(
      'mixed-accents',
      `The page uses ${accents.size} accent hues. One accent per page.`,
      [...accents.values()],
      { hues: accents.size }
    );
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
  return findings;
}

export async function inspectPaintedRules(
  page: Page,
  surface: PaintedSurface
): Promise<readonly PaintedRuleFinding[]> {
  return page.evaluate(collectPaintedRuleFindings, {
    limits: PAINTED_RULES,
    surface,
  });
}

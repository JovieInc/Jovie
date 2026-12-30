import type { PaintedKit } from './route-dom-painted-kit';

/** Painted rules on ink, colour, edges and lines. Runs in the page: no imports. */
export function collectInkRules(kit: PaintedKit): void {
  const {
    limits,
    px,
    round,
    add,
    paint,
    hueGap,
    coloured,
    gradients,
    COLOUR_EXEMPT,
    root,
    all,
    ownText,
  } = kit;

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
}

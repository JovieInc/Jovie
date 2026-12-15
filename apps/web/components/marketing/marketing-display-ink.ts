const FALLBACKS = ['monospace', 'serif'] as const;

function physicalInk(metrics: TextMetrics) {
  return [
    metrics.width,
    metrics.actualBoundingBoxLeft,
    metrics.actualBoundingBoxRight,
    metrics.actualBoundingBoxAscent,
    metrics.actualBoundingBoxDescent,
  ];
}

function sameInk(left: readonly number[], right: readonly number[]) {
  return left.every((value, index) => value === right[index]);
}

function faceName(family: string) {
  return family
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .toLowerCase();
}

export function measureMarketingDisplayInk(
  element: HTMLElement,
  context: CanvasRenderingContext2D
): number | null {
  const { direction, fontFamily, fontSize, fontStyle, fontWeight } =
    getComputedStyle(element);
  const text = element.textContent?.trimStart();
  if (!text || direction !== 'ltr') return null;
  const glyph = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    .segment(text)
    .containing(0)?.segment;
  const family = fontFamily.split(',')[0]?.trim();
  const prefix = `${fontStyle} ${fontWeight} ${fontSize}`;
  if (
    !glyph ||
    !family ||
    !Array.from(document.fonts).some(
      face =>
        face.status === 'loaded' && faceName(face.family) === faceName(family)
    ) ||
    !document.fonts.check(`${prefix} ${family}`, glyph)
  ) {
    return null;
  }

  const measure = (stack: string) => {
    context.font = `${prefix} ${stack}`;
    return physicalInk(context.measureText(glyph));
  };
  const first = measure(`${family}, ${FALLBACKS[0]}`);
  const second = measure(`${family}, ${FALLBACKS[1]}`);
  if (
    !first.every(Number.isFinite) ||
    !sameInk(first, second) ||
    FALLBACKS.some(fallback => sameInk(first, measure(fallback)))
  ) {
    return null;
  }
  return first[1] ?? null;
}

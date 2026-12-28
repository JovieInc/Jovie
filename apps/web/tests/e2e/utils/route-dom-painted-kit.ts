import type {
  PAINTED_RULES,
  PaintedRuleFinding,
  PaintedRuleKind,
} from './route-dom-painted-rules';

interface Paint {
  readonly l: number;
  readonly c: number;
  readonly h: number;
  readonly a: number;
}

/**
 * Shared measuring tools for the painted design rules. Runs in the page, as
 * source text: no imports, no closures.
 */
export function createPaintedKit(limits: typeof PAINTED_RULES) {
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

  return {
    limits,
    findings,
    px,
    round,
    add,
    paint,
    hueGap,
    coloured,
    gradients,
    visible,
    COLOUR_EXEMPT,
    PRODUCT_SHOT,
    root,
    all,
    ownText,
    inkBox,
  };
}

export type PaintedKit = ReturnType<typeof createPaintedKit>;

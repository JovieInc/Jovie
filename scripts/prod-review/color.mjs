/**
 * Color reading for rendered production CSS: parse a CSS color to sRGB,
 * convert to OKLab/OKLCH, and classify it against the repo's palette
 * (neutrals plus the accent pack). Pure.
 */
import { splitTop } from './css-parse.mjs';

const NAMED = {
  black: '#000000',
  white: '#ffffff',
  transparent: '#00000000',
  red: '#ff0000',
  blue: '#0000ff',
  green: '#008000',
  yellow: '#ffff00',
  orange: '#ffa500',
  purple: '#800080',
  pink: '#ffc0cb',
  gray: '#808080',
  grey: '#808080',
  silver: '#c0c0c0',
  cyan: '#00ffff',
  magenta: '#ff00ff',
  lime: '#00ff00',
  navy: '#000080',
  teal: '#008080',
};

function hexToRgba(hex) {
  let body = hex.replace('#', '');
  if (body.length === 3 || body.length === 4)
    body = [...body].map(c => c + c).join('');
  if (!/^[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(body)) return null;
  const n = Number.parseInt(body.slice(0, 6), 16);
  const a = body.length === 8 ? Number.parseInt(body.slice(6), 16) / 255 : 1;
  return {
    r: ((n >> 16) & 255) / 255,
    g: ((n >> 8) & 255) / 255,
    b: (n & 255) / 255,
    a,
  };
}

const toLinear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLinear = c =>
  c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;

export function rgbToOklab({ r, g, b }) {
  const lr = toLinear(r);
  const lg = toLinear(g);
  const lb = toLinear(b);
  const l = Math.cbrt(
    0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb
  );
  const m = Math.cbrt(
    0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb
  );
  const s = Math.cbrt(
    0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb
  );
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

export function oklabToRgb({ L, a, b }) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = v => Math.min(1, Math.max(0, v));
  return {
    r: clamp(
      fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)
    ),
    g: clamp(
      fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)
    ),
    b: clamp(
      fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)
    ),
  };
}

function num(part, scale = 1) {
  const p = String(part).trim();
  if (p === 'none') return 0;
  if (p.endsWith('%')) return (Number.parseFloat(p) / 100) * scale;
  const n = Number.parseFloat(p);
  return Number.isFinite(n) ? n : null;
}

function channels(inner) {
  // "r g b / a" or "r, g, b, a"
  const [main, alpha] = inner.includes('/') ? inner.split('/') : [inner, null];
  const parts = main.includes(',') ? main.split(',') : main.trim().split(/\s+/);
  const out = parts.map(p => p.trim()).filter(Boolean);
  if (alpha === null && parts.length === 4 && main.includes(','))
    return { parts: out.slice(0, 3), alpha: out[3] };
  return { parts: out, alpha: alpha?.trim() ?? null };
}

function alphaOf(raw) {
  if (raw === null || raw === undefined) return 1;
  const a = num(raw, 1);
  return a === null ? null : Math.min(1, Math.max(0, a));
}

function hslToRgb(h, s, l) {
  const k = n => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = n =>
    l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return { r: f(0), g: f(8), b: f(4) };
}

/**
 * Parse one CSS color to { r, g, b, a } (sRGB 0..1), or null. Handles hex,
 * rgb(a), hsl(a), oklch, oklab, a few names, and color-mix() in any space
 * (mixed in OKLab).
 */
export function parseColor(input) {
  const text = String(input ?? '')
    .trim()
    .toLowerCase();
  if (!text) return null;
  if (text.startsWith('#')) return hexToRgba(text);
  if (NAMED[text]) return hexToRgba(NAMED[text]);
  if (text === 'currentcolor') return null;
  const fn = /^([a-z-]+)\((.*)\)$/s.exec(text);
  if (!fn) return null;
  const [, name, inner] = fn;
  if (name === 'rgb' || name === 'rgba') {
    const { parts, alpha } = channels(inner);
    if (parts.length < 3) return null;
    const [r, g, b] = parts.map(p => num(p, 255));
    if ([r, g, b].some(v => v === null)) return null;
    const a = alphaOf(alpha);
    return a === null ? null : { r: r / 255, g: g / 255, b: b / 255, a };
  }
  if (name === 'hsl' || name === 'hsla') {
    const { parts, alpha } = channels(inner);
    if (parts.length < 3) return null;
    const h = Number.parseFloat(parts[0]);
    const s = num(parts[1].endsWith('%') ? parts[1] : `${parts[1]}%`, 1);
    const l = num(parts[2].endsWith('%') ? parts[2] : `${parts[2]}%`, 1);
    const a = alphaOf(alpha);
    if ([h, s, l, a].some(v => v === null || Number.isNaN(v))) return null;
    return { ...hslToRgb(((h % 360) + 360) % 360, s, l), a };
  }
  if (name === 'oklch' || name === 'oklab') {
    const { parts, alpha } = channels(inner);
    if (parts.length < 3) return null;
    const L = num(parts[0], 1);
    const a = alphaOf(alpha);
    if (L === null || a === null) return null;
    if (name === 'oklab') {
      const A = num(parts[1], 0.4);
      const B = num(parts[2], 0.4);
      if (A === null || B === null) return null;
      return { ...oklabToRgb({ L, a: A, b: B }), a };
    }
    const C = num(parts[1], 0.4);
    const H = Number.parseFloat(parts[2]);
    if (C === null || (Number.isNaN(H) && parts[2] !== 'none')) return null;
    const h = ((Number.isNaN(H) ? 0 : H) * Math.PI) / 180;
    return { ...oklabToRgb({ L, a: C * Math.cos(h), b: C * Math.sin(h) }), a };
  }
  if (name === 'lab' || name === 'lch') {
    const { parts, alpha } = channels(inner);
    if (parts.length < 3) return null;
    const L = num(parts[0].endsWith('%') ? parts[0] : parts[0], 100);
    const a = alphaOf(alpha);
    let A;
    let B;
    if (name === 'lab') {
      A = num(parts[1], 125);
      B = num(parts[2], 125);
    } else {
      const C = num(parts[1], 150);
      const H = (Number.parseFloat(parts[2]) * Math.PI) / 180;
      A = C * Math.cos(Number.isNaN(H) ? 0 : H);
      B = C * Math.sin(Number.isNaN(H) ? 0 : H);
    }
    if ([L, A, B, a].some(v => v === null || Number.isNaN(v))) return null;
    return { ...labToRgb(L, A, B), a };
  }
  if (name === 'color-mix') {
    const args = splitTop(inner, ',').map(s => s.trim());
    if (args.length !== 3) return null;
    const read = arg => {
      const m = /^(.*?)(?:\s+(\d*\.?\d+)%)?$/s.exec(arg);
      return {
        color: parseColor(m[1]),
        pct: m[2] === undefined ? null : Number(m[2]) / 100,
      };
    };
    const x = read(args[1]);
    const y = read(args[2]);
    if (!x.color || !y.color) return null;
    let px = x.pct;
    let py = y.pct;
    if (px === null && py === null) px = py = 0.5;
    else if (px === null) px = 1 - py;
    else if (py === null) py = 1 - px;
    const total = px + py;
    if (total <= 0) return null;
    const wx = px / total;
    // Premultiplied mix: mixing with transparent keeps the hue, drops alpha.
    const ax = x.color.a * wx;
    const ay = y.color.a * (1 - wx);
    const alpha = (ax + ay) * Math.min(1, total);
    if (ax + ay === 0) return { r: 0, g: 0, b: 0, a: 0 };
    const lx = rgbToOklab(x.color);
    const ly = rgbToOklab(y.color);
    const mix = k => (lx[k] * ax + ly[k] * ay) / (ax + ay);
    return {
      ...oklabToRgb({ L: mix('L'), a: mix('a'), b: mix('b') }),
      a: alpha,
    };
  }
  return null;
}

/** CIE Lab (D50, as CSS lab()) to sRGB. */
function labToRgb(L, A, B) {
  const e = 216 / 24389;
  const k = 24389 / 27;
  const fy = (L + 16) / 116;
  const fx = A / 500 + fy;
  const fz = fy - B / 200;
  const xr = fx ** 3 > e ? fx ** 3 : (116 * fx - 16) / k;
  const yr = L > k * e ? fy ** 3 : L / k;
  const zr = fz ** 3 > e ? fz ** 3 : (116 * fz - 16) / k;
  const X = xr * 0.96422;
  const Y = yr;
  const Z = zr * 0.82521;
  // Bradford D50 -> D65, then XYZ -> linear sRGB.
  const x =
    0.9554734527042182 * X - 0.023098536874261423 * Y + 0.0632593086610217 * Z;
  const y =
    -0.028369706963208136 * X +
    1.0099954580058226 * Y +
    0.021041398966943008 * Z;
  const z =
    0.012314001688319899 * X -
    0.020507696433477912 * Y +
    1.3303659366080753 * Z;
  const clamp = v => Math.min(1, Math.max(0, v));
  return {
    r: clamp(
      fromLinear(
        3.2409699419045226 * x - 1.537383177570094 * y - 0.4986107602930034 * z
      )
    ),
    g: clamp(
      fromLinear(
        -0.9692436362808796 * x +
          1.8759675015077202 * y +
          0.04155505740717559 * z
      )
    ),
    b: clamp(
      fromLinear(
        0.05563007969699366 * x -
          0.20397695888897652 * y +
          1.0569715142428786 * z
      )
    ),
  };
}

/** Largest per-channel error (0..255) a tint may have against its accent mix. */
export const TINT_TOLERANCE = 4 / 255;

/**
 * Whether `rgb` is `accent` mixed toward one neutral (white, black or a grey):
 * C = t·P + (1 − t)·n on every sRGB channel. A tint or shade of a pack
 * accent is still the pack; a different hue at the same lightness is not.
 */
export function tintOf(rgb, accent) {
  const P = [accent.r, accent.g, accent.b];
  const C = [rgb.r, rgb.g, rgb.b];
  const mean = v => (v[0] + v[1] + v[2]) / 3;
  const mp = mean(P);
  const mc = mean(C);
  const varP = P.reduce((s, p) => s + (p - mp) ** 2, 0);
  if (varP < 1e-6) return null;
  const t = P.reduce((s, p, i) => s + (p - mp) * (C[i] - mc), 0) / varP;
  const m = mc - t * mp;
  if (t <= 0.05 || t > 1.02) return null;
  const n = t >= 0.999 ? 0 : m / (1 - t);
  if (n < -0.02 || n > 1.02) return null;
  const residual = Math.max(...P.map((p, i) => Math.abs(t * p + m - C[i])));
  return residual <= TINT_TOLERANCE ? { t, neutral: n } : null;
}

export function toHex({ r, g, b }) {
  return `#${[r, g, b]
    .map(v =>
      Math.round(v * 255)
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`;
}

export function chroma(rgb) {
  const { a, b } = rgbToOklab(rgb);
  return Math.hypot(a, b);
}

export function distance(x, y) {
  const p = rgbToOklab(x);
  const q = rgbToOklab(y);
  return Math.hypot(p.L - q.L, p.a - q.a, p.b - q.b);
}

/** Every color token inside a CSS value (gradients, shadows, borders). */
export function colorTokens(value) {
  const text = String(value ?? '');
  const out = [];
  const re =
    /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|color-mix)\(/gi;
  for (const m of text.matchAll(re)) {
    if (m[0].startsWith('#')) {
      out.push(m[0]);
      continue;
    }
    let depth = 0;
    let end = m.index + m[0].length - 1;
    for (; end < text.length; end++) {
      if (text[end] === '(') depth++;
      else if (text[end] === ')') {
        depth--;
        if (depth === 0) break;
      }
    }
    out.push(text.slice(m.index, end + 1));
    re.lastIndex = end + 1;
  }
  for (const m of text.matchAll(
    /(?<![\w#-])(white|black|red|blue|green|yellow|orange|purple|pink|cyan|magenta|lime|teal|navy)(?![\w-])/gi
  ))
    out.push(m[1]);
  return out;
}

/** Palette tolerances (OKLab units; ~0.02 is a just-noticeable step). */
export const NEUTRAL_MAX_CHROMA = 0.03;
export const PACK_MATCH_DISTANCE = 0.015;
/** Below this alpha a color does not visibly paint. */
export const MIN_VISIBLE_ALPHA = 0.04;

/**
 * Build the palette from the repo's color source of truth.
 * @param {{ accents: Record<string,string>, marks?: string[], extra?: string[] }} source
 */
export function buildPalette({ accents, marks = [], extra = [] }) {
  const entries = [];
  for (const [name, hex] of Object.entries(accents))
    entries.push({ name, hex, rgb: hexToRgba(hex) });
  for (const hex of marks)
    entries.push({ name: 'mark', hex, rgb: hexToRgba(hex) });
  for (const hex of extra)
    entries.push({ name: 'pack-variant', hex, rgb: hexToRgba(hex) });
  return entries.filter(e => e.rgb);
}

/**
 * Classify a parsed color: invisible, neutral, a pack accent, or off-pack
 * (with the nearest pack color for the evidence line).
 */
export function classify(rgba, palette) {
  if (!rgba || rgba.a < MIN_VISIBLE_ALPHA) return { kind: 'invisible' };
  const c = chroma(rgba);
  if (c <= NEUTRAL_MAX_CHROMA) return { kind: 'neutral', chroma: c };
  let best = null;
  for (const entry of palette) {
    const d = distance(rgba, entry.rgb);
    if (!best || d < best.d) best = { d, entry };
  }
  if (best && best.d <= PACK_MATCH_DISTANCE)
    return { kind: 'pack', accent: best.entry.name };
  for (const entry of palette) {
    const tint = tintOf(rgba, entry.rgb);
    if (tint)
      return {
        kind: 'pack',
        accent: entry.name,
        tint: Math.round(tint.t * 100) / 100,
      };
  }
  return {
    kind: 'off-pack',
    hex: toHex(rgba),
    nearest: best?.entry.name ?? null,
    nearestHex: best?.entry.hex ?? null,
    distance: best ? Math.round(best.d * 1000) / 1000 : null,
  };
}

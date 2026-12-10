/**
 * Shared paint helpers for the public playlist CTA proof (TIM-92).
 *
 * Colours are compared in browser-native sRGB bytes, never as serialized
 * strings: Chromium serializes the shipped dark hover as `oklab(… / 0.9)`,
 * so string equality against a resolved `rgb()` token rejects valid shipped
 * behaviour.
 */

export type Rgba = {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
};

export type CtaPaint = {
  readonly background: Rgba;
  readonly color: Rgba;
  readonly opacity: string;
  readonly borderRadius: string;
  readonly boxShadow: string;
  readonly outlineStyle: string;
  readonly outlineWidth: string;
  readonly outlineColor: Rgba;
  readonly width: number;
  readonly height: number;
};

/** sRGB bytes for any CSS colour Chromium can paint, including oklab/color(). */
export function sampleSrgb(color: string): Rgba {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2d context');
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  return { r, g, b, a };
}

/** Effective paint of `over` composited onto an opaque `under`. */
export function composite(over: Rgba, under: Rgba): Rgba {
  const alpha = over.a / 255;
  return {
    r: Math.round(over.r * alpha + under.r * (1 - alpha)),
    g: Math.round(over.g * alpha + under.g * (1 - alpha)),
    b: Math.round(over.b * alpha + under.b * (1 - alpha)),
    a: 255,
  };
}

/** Resolve a CSS custom property on `host` and return its painted sRGB bytes. */
export function resolveToken(host: Element, token: string): Rgba {
  const probe = document.createElement('div');
  probe.style.background = `var(${token})`;
  host.appendChild(probe);
  const value = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return sampleSrgb(value);
}

export function paintOf(element: Element): CtaPaint {
  const style = getComputedStyle(element);
  const box = element.getBoundingClientRect();
  return {
    background: sampleSrgb(style.backgroundColor),
    color: sampleSrgb(style.color),
    opacity: style.opacity,
    borderRadius: style.borderRadius,
    boxShadow: style.boxShadow,
    outlineStyle: style.outlineStyle,
    outlineWidth: style.outlineWidth,
    outlineColor: sampleSrgb(style.outlineColor),
    width: box.width,
    height: box.height,
  };
}

export function canvasPaint(doc: Document): Rgba {
  const body = doc.body;
  return sampleSrgb(getComputedStyle(body).backgroundColor);
}

export const SPOTIFY_CTA_SELECTOR =
  'a[href^="https://open.spotify.com/playlist/"]';

export const SPOTIFY_PLAYLIST_ID = '37i9dQZF1DXcBWIGoYBM5M';
export const SPOTIFY_URL = `https://open.spotify.com/playlist/${SPOTIFY_PLAYLIST_ID}`;

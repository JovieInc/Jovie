/**
 * Email design tokens (JOV-17955). The only place an email picks a colour.
 * Light values are inlined; dark values apply through prefers-color-scheme and
 * Outlook's data-ogsc/data-ogsb hooks in the shared layout.
 */

import { DESIGN_TOKENS } from '@/lib/design/generated/design-tokens';

/** Converts a canonical `hsl(h, s%, l%)` token to hex so Outlook can read it. */
function hslTokenToHex(token: string): string {
  const match = /^hsl\(\s*([\d.]+),\s*([\d.]+)%,\s*([\d.]+)%\s*\)$/.exec(token);
  if (!match) throw new Error(`Unsupported colour token: ${token}`);
  const [h, s, l] = [
    Number(match[1]),
    Number(match[2]) / 100,
    Number(match[3]) / 100,
  ];
  const a = s * Math.min(l, 1 - l);
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    const value = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

const { brand, accent, gray } = DESIGN_TOKENS;
const lightSecondary = hslTokenToHex(gray['11']);

/**
 * Every value comes from the canonical design tokens (apps/web/design/tokens.json):
 * ink and cream for surfaces and the button, gray step 11 (AA on white) and the
 * dark accent gray for quiet text.
 */
export const EMAIL_THEME = {
  light: {
    background: 'white',
    text: brand.ink,
    secondary: lightSecondary,
    tertiary: lightSecondary,
    buttonBackground: brand.ink,
    buttonText: 'white',
  },
  dark: {
    background: brand.ink,
    text: brand.cream,
    secondary: accent.dark.gray,
    tertiary: accent.dark.gray,
    buttonBackground: brand.cream,
    buttonText: brand.ink,
  },
} as const;

export const FONT_STACK =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
export const MONO_STACK =
  'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
export const CONTENT_WIDTH = 560;

/** A quiet footer line. `html` must already be escaped. */
export function emailFooterLine(html: string): string {
  return `<p class="jv-tertiary" style="margin: 0 0 8px; font-family: ${FONT_STACK}; font-size: 12px; line-height: 18px; color: ${EMAIL_THEME.light.tertiary};">${html}</p>`;
}

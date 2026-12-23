/**
 * Email design tokens (JOV-17955). The only place an email colour is written.
 * Light values are inlined; dark values apply through prefers-color-scheme and
 * Outlook's data-ogsc/data-ogsb hooks in the shared layout.
 */

export const EMAIL_THEME = {
  light: {
    background: '#ffffff',
    text: '#08090a',
    secondary: '#55575d',
    tertiary: '#7c7e84',
    buttonBackground: '#08090a',
    buttonText: '#ffffff',
  },
  dark: {
    background: '#07080a',
    text: '#f5f5f7',
    secondary: '#a1a1a6',
    tertiary: '#86868b',
    buttonBackground: '#ffffff',
    buttonText: '#08090a',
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

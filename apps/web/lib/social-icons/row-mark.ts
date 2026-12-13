import { normalizeSocialIconKey, SOCIAL_ICON_DATA } from './icon-data';

/** Wordmarks that collapse to a dash at Presence row scale (JOV pass 3). */
export const SOCIAL_ICON_ROW_MARKS: Readonly<
  Record<string, { readonly viewBox: string; readonly path: string }>
> = {
  venmo: {
    viewBox: '0 8 4.2 7',
    path: 'M0 9.969l.705 4.2h1.757c.77-1.01 1.718-2.448 1.718-3.554 0-.347-.073-.622-.235-.889l-1.402.283Z',
  },
};

export function shouldUseSocialIconRowMark(platform: string): boolean {
  return normalizeSocialIconKey(platform) in SOCIAL_ICON_ROW_MARKS;
}

export function getSocialIconRowMark(platform: string):
  | {
      readonly hex: string;
      readonly viewBox: string;
      readonly path: string;
    }
  | undefined {
  const key = normalizeSocialIconKey(platform);
  const row = SOCIAL_ICON_ROW_MARKS[key];
  const entry = SOCIAL_ICON_DATA[key];
  if (!row || !entry) return undefined;
  return { hex: entry.hex, viewBox: row.viewBox, path: row.path };
}

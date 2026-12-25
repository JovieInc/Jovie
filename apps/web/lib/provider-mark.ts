import { getRegistryEntry, normalizePlatformKey } from '@/lib/dsp-registry';
import { URL_ONLY_DSPS } from '@/lib/dsp-url-only';
import {
  normalizeSocialIconKey,
  SOCIAL_ICON_DATA,
} from '@/lib/social-icons/icon-data';

/**
 * Same stroke path SocialIcon uses for an unknown platform. The provider-walk
 * ratchet classifies this exact string as the generic link, not a brand glyph.
 */
export const GENERIC_LINK_PATH =
  'M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1';

/** Circle used when a registry logo is a monogram (circle plus letters, no path). */
const MONOGRAM_DISC_PATH = 'M12 2a10 10 0 1 1 0 20 10 10 0 1 1 0-20';

const PATH_RE = /<path\b[^>]*\sd="([^"]+)"/g;

export interface ProviderMark {
  readonly key: string | null;
  readonly name: string;
  readonly accent: string | null;
  readonly known: boolean;
  readonly paths: readonly string[];
  readonly monogram: string | null;
  readonly generic: boolean;
}

function logoPaths(svg: string | undefined): string[] {
  if (!svg) return [];
  return [...svg.matchAll(PATH_RE)]
    .map(match => match[1])
    .filter((path): path is string => Boolean(path));
}

function socialPath(key: string): string | null {
  return SOCIAL_ICON_DATA[normalizeSocialIconKey(key)]?.path ?? null;
}

function humanizeProviderName(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return 'Link';
  return trimmed
    .replaceAll(/[_-]+/g, ' ')
    .replaceAll(/([a-z\d])([A-Z])/g, '$1 $2')
    .replaceAll(/\s+/g, ' ')
    .replace(/\b\w/g, char => char.toUpperCase());
}

function monogramLetters(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .map(word => word[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return letters || name.slice(0, 2).toUpperCase();
}

const URL_ONLY_ICON_KEYS = new Map<string, string>(
  URL_ONLY_DSPS.flatMap(dsp =>
    'iconKey' in dsp && dsp.iconKey ? [[dsp.key, dsp.iconKey]] : []
  )
);

/**
 * One glyph for every ingested provider. A registry key always gets a brand
 * path (published glyph, logo path, or monogram disc). An unknown string gets
 * the named generic link and never throws.
 */
export function resolveProviderMark(provider: string): ProviderMark {
  const key = normalizePlatformKey(provider);
  const entry = key ? getRegistryEntry(key) : undefined;
  if (!entry) {
    return {
      key: null,
      name: humanizeProviderName(provider),
      accent: null,
      known: false,
      paths: [GENERIC_LINK_PATH],
      monogram: null,
      generic: true,
    };
  }

  const iconKey = URL_ONLY_ICON_KEYS.get(entry.key);
  const published =
    socialPath(entry.key) ??
    entry.aliases.map(alias => socialPath(alias)).find(Boolean) ??
    (iconKey ? socialPath(iconKey) : null) ??
    null;
  const paths = published ? [published] : logoPaths(entry.logoSvg);
  if (paths.length > 0) {
    return {
      key: entry.key,
      name: entry.name,
      accent: entry.color,
      known: true,
      paths,
      monogram: null,
      generic: false,
    };
  }

  return {
    key: entry.key,
    name: entry.name,
    accent: entry.color,
    known: true,
    paths: [MONOGRAM_DISC_PATH],
    monogram: monogramLetters(entry.name),
    generic: false,
  };
}

export function providerIconPath(provider: string): string {
  return resolveProviderMark(provider).paths.join(' ');
}

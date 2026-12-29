/**
 * Provider-walk ratchet (JOV-18005).
 *
 * Walks every ingested provider — each DSP_REGISTRY key, each
 * SERVICE_TO_PROVIDER value, and each ProviderKey — through the display and
 * link layers. Fails when a new gap appears, the hard-coded map-file list
 * grows, or a baseline entry no longer reproduces. Shrink
 * provider-walk-baseline.json in the same PR that closes a gap.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DspLogo } from '@/components/atoms/DspLogo';
import { ProviderIcon } from '@/components/atoms/ProviderIcon';
import { DspProviderIcon } from '@/components/features/dashboard/atoms/DspProviderIcon';
import { PROVIDER_CONFIG } from '@/lib/discography/config';
import type { ProviderKey } from '@/lib/discography/types';
import {
  DSP_REGISTRY,
  getDspDisplayName,
  getRegistryEntry,
  PROVIDER_DOMAINS,
  SERVICE_TO_PROVIDER,
} from '@/lib/dsp-registry';

vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light', theme: 'light' }),
}));

const LAYERS = [
  'display_name',
  'brand_color',
  'icon',
  'logo',
  'provider_membership',
  'domains',
  'listen_page',
  'search_url',
] as const;

type Layer = (typeof LAYERS)[number];
type Status = 'ok' | 'gap' | 'exempt';

interface WalkEntry {
  provider: string;
  layer: Layer;
  status: Status;
  reason?: string;
}

interface WalkBaseline {
  schema: string;
  entries: WalkEntry[];
  mapFiles: string[];
}

const SCHEMA = 'jovie.provider-walk-ratchet/v1';
// @queue-drift-baseline {"baseline":"apps/web/tests/lib/dsp/provider-walk-baseline.json","semantic":"exact-match","reason":"Not migrated: a recorded gap that no longer reproduces fails until this JSON is shrunk in the same PR, so two gap removals can fail a combined head."}
const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;
const GENERIC_LINK_PATH =
  'M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1';
/**
 * `apple_music` is the sentinel for a hardcoded display-name map. A quoted
 * product name, including `name: 'Apple Music'` inside the provider object,
 * is a name map. URL placeholders, seed URLs, key echoes, package ids,
 * limiter keys, icon paths, rate limits, segment weights, and host lists
 * are not.
 */
const QUOTED_PROVIDER_VALUE = /apple_music:\s*(['"`])([^'"`]*)\1/;
const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  '.next',
  'coverage',
  '.turbo',
  '.git',
  'storybook-static',
]);
const REGISTRY_FILES = new Set([
  'apps/web/lib/dsp-registry.ts',
  'apps/web/lib/dsp-registry-builders.ts',
  'apps/web/lib/dsp-registry-types.ts',
  'apps/web/lib/dsp-url-only.ts',
]);

const repoRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../..'
);
const baselinePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  'provider-walk-baseline.json'
);

afterEach(() => {
  cleanup();
});

function readProviderKeys(): string[] {
  const source = readFileSync(
    resolve(repoRoot, 'apps/web/lib/discography/types.ts'),
    'utf8'
  );
  if (/export type ProviderKey = DspRegistryKey\b/.test(source)) {
    return DSP_REGISTRY.map(entry => entry.key);
  }
  const match = source.match(/export type ProviderKey =\n([\s\S]*?);/);
  if (!match?.[1]) {
    throw new Error('ProviderKey union not found in discography/types.ts');
  }
  const keys = [...match[1].matchAll(/'([a-z0-9_]+)'/g)].map(hit => hit[1]);
  if (keys.length === 0) {
    throw new Error('ProviderKey union parsed empty');
  }
  return keys;
}

function ingestedProviders(): string[] {
  return [
    ...new Set([
      ...DSP_REGISTRY.map(entry => entry.key),
      ...Object.values(SERVICE_TO_PROVIDER),
      ...readProviderKeys(),
    ]),
  ].sort();
}

type Glyph = 'brand' | 'circle-help' | 'generic-link' | 'missing';

function classify(html: string): Glyph {
  if (html.includes('circle-help')) return 'circle-help';
  if (html.includes(GENERIC_LINK_PATH)) return 'generic-link';
  if (html.includes('<path')) return 'brand';
  return 'missing';
}

function renderGlyph(node: ReactElement): Glyph {
  try {
    const view = render(node);
    const glyph = classify(view.container.innerHTML);
    view.unmount();
    return glyph;
  } catch {
    return 'missing';
  }
}

function providerIconGlyph(provider: string): Glyph {
  return renderGlyph(<ProviderIcon provider={provider as ProviderKey} />);
}

function logoGlyphs(provider: string): { logo: Glyph; providerIcon: Glyph } {
  return {
    logo: renderGlyph(<DspLogo provider={provider as ProviderKey} />),
    providerIcon: renderGlyph(<DspProviderIcon provider={provider as never} />),
  };
}

/**
 * Reverse of PROVIDER_DOMAINS, matching providerForExternalUrl: first
 * registry hit wins, and youtube_shorts only claims /shorts/ paths.
 */
function providerForUrl(value: string): string | null {
  const url = new URL(value);
  return (
    Object.entries(PROVIDER_DOMAINS).find(
      ([provider, domains]) =>
        (provider !== 'youtube_shorts' ||
          url.pathname.startsWith('/shorts/')) &&
        domains.some(
          domain =>
            url.hostname === domain || url.hostname.endsWith(`.${domain}`)
        )
    )?.[0] ?? null
  );
}

function domainGap(provider: string): string | undefined {
  const domains = PROVIDER_DOMAINS[provider];
  if (!domains || domains.length === 0) return 'no-domain';
  let mapped: string | null = null;
  for (const domain of domains) {
    for (const path of ['/', '/shorts/probe']) {
      const hit = providerForUrl(`https://${domain}${path}`);
      if (hit === provider) return undefined;
      mapped = mapped ?? hit;
    }
  }
  return mapped ? `maps-to:${mapped}` : 'unmapped';
}

function logoGap(logo: Glyph, providerIcon: Glyph): string | undefined {
  const parts: string[] = [];
  if (logo !== 'brand') parts.push('dsp-logo-missing');
  if (providerIcon === 'generic-link') {
    parts.push('dsp-provider-icon-generic');
  } else if (providerIcon === 'circle-help') {
    parts.push('dsp-provider-icon-circle-help');
  } else if (providerIcon !== 'brand') {
    parts.push('dsp-provider-icon-missing');
  }
  return parts.length > 0 ? parts.join('+') : undefined;
}

function membership(
  provider: string,
  providerKeys: ReadonlySet<string>
): Pick<WalkEntry, 'status' | 'reason'> {
  const inConfig = provider in PROVIDER_CONFIG;
  const inUnion = providerKeys.has(provider);
  if (inConfig && inUnion) return { status: 'ok' };
  const category = getRegistryEntry(provider)?.category;
  if (category && category !== 'streaming') {
    if (inConfig || inUnion) {
      return { status: 'gap', reason: 'partial-membership' };
    }
    return { status: 'exempt', reason: `non-streaming:${category}` };
  }
  const missing = [
    inUnion ? null : 'not-in-provider-key',
    inConfig ? null : 'not-in-provider-config',
  ].filter(Boolean);
  return { status: 'gap', reason: missing.join('+') };
}

function layerResult(
  provider: string,
  layer: Layer,
  providerKeys: ReadonlySet<string>,
  glyphs: { icon: Glyph; logo: Glyph; providerIcon: Glyph }
): WalkEntry {
  const entry = getRegistryEntry(provider);
  const fail = (reason: string): WalkEntry => ({
    provider,
    layer,
    status: 'gap',
    reason,
  });
  const ok = (): WalkEntry => ({ provider, layer, status: 'ok' });

  switch (layer) {
    case 'display_name': {
      const name = getDspDisplayName(provider);
      if (!name) return fail('missing');
      if (name === provider) return fail('raw-key');
      return ok();
    }
    case 'brand_color': {
      const color = entry?.color ?? PROVIDER_CONFIG[provider]?.accent;
      return color && HEX_COLOR.test(color) ? ok() : fail('missing');
    }
    case 'icon': {
      if (glyphs.icon === 'brand') return ok();
      return fail(glyphs.icon);
    }
    case 'logo': {
      const reason = logoGap(glyphs.logo, glyphs.providerIcon);
      return reason ? fail(reason) : ok();
    }
    case 'provider_membership': {
      const result = membership(provider, providerKeys);
      return { provider, layer, ...result };
    }
    case 'domains': {
      const reason = domainGap(provider);
      return reason ? fail(reason) : ok();
    }
    case 'listen_page':
      return typeof entry?.showOnListenPage === 'boolean'
        ? ok()
        : fail('missing');
    case 'search_url': {
      const template = entry?.searchUrlTemplate;
      if (template === null) return ok();
      if (typeof template === 'string' && template.length > 0) return ok();
      return fail('missing');
    }
  }
}

function walk(): WalkEntry[] {
  const providerKeys = new Set(readProviderKeys());
  const entries: WalkEntry[] = [];
  for (const provider of ingestedProviders()) {
    const glyphs = {
      icon: providerIconGlyph(provider),
      ...logoGlyphs(provider),
    };
    for (const layer of LAYERS) {
      entries.push(layerResult(provider, layer, providerKeys, glyphs));
    }
  }
  return entries;
}

function isNonDisplayName(value: string): boolean {
  if (value.length === 0) return true;
  if (value === 'apple_music' || value.startsWith('apple_music:')) return true;
  if (
    value.includes('://') ||
    value.startsWith('http') ||
    value.startsWith('/')
  ) {
    return true;
  }
  if (value.includes('@')) return true;
  if (value.startsWith('music-resolver:') || value.startsWith('com.')) {
    return true;
  }
  if (!/[A-Za-z]/.test(value)) return true;
  return !value.includes(' ') && value === value.toLowerCase();
}

function providerObjectBody(source: string, key: string): string | null {
  const start = source.search(new RegExp(`\\b${key}:\\s*\\{`));
  if (start < 0) return null;
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, index);
    }
  }
  return null;
}

function isProviderDisplayNameMap(source: string): boolean {
  const match = QUOTED_PROVIDER_VALUE.exec(source);
  if (match && !isNonDisplayName(match[2] ?? '')) return true;
  const body = providerObjectBody(source, 'apple_music');
  if (!body) return false;
  const name = body.match(/\bname:\s*(['"`])([^'"`]+)\1/);
  return name !== null && !isNonDisplayName(name[2] ?? '');
}

function listMapFiles(): string[] {
  const hits: string[] = [];
  const visit = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (SKIP_DIRS.has(name)) continue;
      const path = join(dir, name);
      const stat = statSync(path);
      if (stat.isDirectory()) {
        visit(path);
        continue;
      }
      if (!name.endsWith('.ts') && !name.endsWith('.tsx')) continue;
      if (name.includes('.test.') || name.includes('.stories.')) continue;
      const rel = relative(repoRoot, path);
      if (REGISTRY_FILES.has(rel)) continue;
      if (isProviderDisplayNameMap(readFileSync(path, 'utf8'))) hits.push(rel);
    }
  };
  visit(resolve(repoRoot, 'apps'));
  visit(resolve(repoRoot, 'packages'));
  return hits.sort();
}

function loadBaseline(): WalkBaseline {
  const parsed = JSON.parse(readFileSync(baselinePath, 'utf8')) as WalkBaseline;
  if (parsed.schema !== SCHEMA) {
    throw new Error(`provider-walk baseline schema is ${parsed.schema}`);
  }
  return parsed;
}

function entryKey(entry: WalkEntry): string {
  return `${entry.provider}\t${entry.layer}`;
}

function formatEntry(entry: WalkEntry): string {
  const reason = entry.reason ? ` (${entry.reason})` : '';
  return `${entry.provider}/${entry.layer}: ${entry.status}${reason}`;
}

describe('display-name map detector', () => {
  it('flags a quoted product name and ignores non-name provider keys', () => {
    expect(isProviderDisplayNameMap("apple_music: 'Apple Music preview'")).toBe(
      true
    );
    expect(isProviderDisplayNameMap('apple_music: "Apple Music"')).toBe(true);
    expect(isProviderDisplayNameMap("apple_music: 'apple_music'")).toBe(false);
    expect(
      isProviderDisplayNameMap(
        "apple_music: 'https://music.apple.com/artist/...'"
      )
    ).toBe(false);
    expect(
      isProviderDisplayNameMap("apple_music: 'music-resolver:apple-music'")
    ).toBe(false);
    expect(
      isProviderDisplayNameMap("apple_music: 'com.apple.android.music'")
    ).toBe(false);
    expect(isProviderDisplayNameMap("slice('apple_music:'.length)")).toBe(
      false
    );
  });

  it('catches a quoted product name in a name field and ignores a URL placeholder', () => {
    const nameMap = `
      apple_music: {
        name: 'Apple Music',
        webFallback: 'https://music.apple.com/artist/{artistId}',
      },
    `;
    const placeholder = `
      apple_music: 'https://music.apple.com/artist/...',
    `;
    expect(isProviderDisplayNameMap(nameMap)).toBe(true);
    expect(isProviderDisplayNameMap(placeholder)).toBe(false);
  });
});

describe('provider walk ratchet', () => {
  it('reproduces the baseline and rejects new gaps or map-file growth', () => {
    const computed = walk();
    const mapFiles = listMapFiles();
    const baseline = loadBaseline();
    const computedByKey = new Map(
      computed.map(entry => [entryKey(entry), entry])
    );
    const baselineByKey = new Map(
      baseline.entries.map(entry => [entryKey(entry), entry])
    );

    const newGaps = computed.filter(entry => {
      const previous = baselineByKey.get(entryKey(entry));
      return entry.status === 'gap' && previous?.status !== 'gap';
    });
    const stale = baseline.entries.filter(entry => {
      const current = computedByKey.get(entryKey(entry));
      if (!current) return true;
      return (
        current.status !== entry.status ||
        (current.reason ?? '') !== (entry.reason ?? '')
      );
    });
    const unlisted = computed.filter(
      entry => !baselineByKey.has(entryKey(entry)) && entry.status !== 'gap'
    );
    const addedMaps = mapFiles.filter(
      file => !baseline.mapFiles.includes(file)
    );
    const removedMaps = baseline.mapFiles.filter(
      file => !mapFiles.includes(file)
    );

    const problems = [
      newGaps.length > 0
        ? `new gaps:\n${newGaps.map(formatEntry).join('\n')}`
        : '',
      stale.length > 0
        ? `baseline entries that no longer reproduce (shrink provider-walk-baseline.json):\n${stale.map(formatEntry).join('\n')}`
        : '',
      unlisted.length > 0
        ? `walk entries missing from the baseline:\n${unlisted.map(formatEntry).join('\n')}`
        : '',
      addedMaps.length > 0
        ? `map-file list grew:\n${addedMaps.join('\n')}`
        : '',
      removedMaps.length > 0
        ? `map files no longer match (shrink the list):\n${removedMaps.join('\n')}`
        : '',
    ].filter(Boolean);

    expect(problems, problems.join('\n\n')).toEqual([]);
    expect(baseline.mapFiles).toEqual([...baseline.mapFiles].sort());
    expect(new Set(baseline.entries.map(entryKey)).size).toBe(
      baseline.entries.length
    );
  });
});

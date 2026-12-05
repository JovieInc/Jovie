/**
 * UTM placement tree: channel → placement, derived from the one preset library.
 *
 * Share menus ask two questions, "where?" (TikTok) then "which spot?" (Story),
 * and copy a tracked link. Both answers come from `UTM_PRESET_CATEGORIES`, so a
 * preset added there shows up in every share menu with no second list to keep
 * in sync. The tracked params feed the same `utm_*` capture the smart link
 * analytics read, so a copied link attributes like any other UTM link.
 */

import { buildUTMUrl } from './build-url';
import { UTM_PRESET_CATEGORIES } from './presets';
import type { UTMContext, UTMPreset } from './types';

export interface UTMPlacement {
  /** Preset id, stable across menus (`tiktok-post`). */
  readonly id: string;
  /** Spot inside the channel ("Post", "Story"), or the full label in a group. */
  readonly label: string;
  readonly description?: string;
  readonly preset: UTMPreset;
}

export interface UTMChannel {
  /** `platform:<utm_source>` for platforms, `group:<category>` otherwise. */
  readonly id: string;
  readonly label: string;
  /** Social icon key when the channel is one platform; null for groups. */
  readonly platform: string | null;
  readonly placements: readonly UTMPlacement[];
}

/** Display names and the label prefixes presets use for each platform. */
const PLATFORM_LABELS: Record<
  string,
  { readonly label: string; readonly prefixes: readonly string[] }
> = {
  tiktok: { label: 'TikTok', prefixes: ['TikTok'] },
  instagram: { label: 'Instagram', prefixes: ['Instagram'] },
  youtube: { label: 'YouTube', prefixes: ['YouTube'] },
  twitter: { label: 'X', prefixes: ['Twitter/X', 'Twitter', 'X'] },
  threads: { label: 'Threads', prefixes: ['Threads'] },
  snapchat: { label: 'Snapchat', prefixes: ['Snapchat'] },
  facebook: { label: 'Facebook', prefixes: ['Facebook'] },
  reddit: { label: 'Reddit', prefixes: ['Reddit'] },
  discord: { label: 'Discord', prefixes: ['Discord'] },
  linkedin: { label: 'LinkedIn', prefixes: ['LinkedIn'] },
  meta: { label: 'Meta', prefixes: ['Meta'] },
  google: { label: 'Google', prefixes: ['Google'] },
  spotify: { label: 'Spotify', prefixes: ['Spotify'] },
};

/** Platforms first, in the order a creator reaches for them. */
const PLATFORM_ORDER = Object.keys(PLATFORM_LABELS);

/** Categories whose presets group by platform; the rest stay as groups. */
const PLATFORM_CATEGORY_IDS = new Set(['social', 'paid']);

const GROUP_LABELS: Record<string, string> = {
  email: 'Email',
  paid: 'Paid',
  music: 'Music Platforms',
  other: 'More',
};

function placementLabel(preset: UTMPreset, prefixes: readonly string[]) {
  for (const prefix of prefixes) {
    if (preset.label.startsWith(`${prefix} `)) {
      return preset.label.slice(prefix.length + 1).trim();
    }
  }
  return preset.label;
}

function sourceOf(preset: UTMPreset): string {
  return preset.params.utm_source?.trim().toLowerCase() ?? '';
}

let cachedTree: readonly UTMChannel[] | null = null;

/**
 * Every channel with its placements, platforms first then grouped presets.
 * Presets whose source has no platform entry (influencer, email lists) fall
 * into their category's group, so no preset is ever dropped.
 */
export function getUTMPlacementTree(): readonly UTMChannel[] {
  if (cachedTree) return cachedTree;

  const byPlatform = new Map<string, UTMPlacement[]>();
  const groups: UTMChannel[] = [];

  for (const category of UTM_PRESET_CATEGORIES) {
    const groupPlacements: UTMPlacement[] = [];
    for (const preset of category.presets) {
      const source = sourceOf(preset);
      const platform = PLATFORM_LABELS[source];
      if (PLATFORM_CATEGORY_IDS.has(category.id) && platform) {
        const placements = byPlatform.get(source) ?? [];
        placements.push({
          id: preset.id,
          label: placementLabel(preset, platform.prefixes),
          description: preset.description,
          preset,
        });
        byPlatform.set(source, placements);
      } else {
        groupPlacements.push({
          id: preset.id,
          label: preset.label,
          description: preset.description,
          preset,
        });
      }
    }
    if (groupPlacements.length > 0) {
      groups.push({
        id: `group:${category.id}`,
        label: GROUP_LABELS[category.id] ?? category.label,
        platform: null,
        placements: groupPlacements,
      });
    }
  }

  const platforms: UTMChannel[] = PLATFORM_ORDER.filter(source =>
    byPlatform.has(source)
  ).map(source => ({
    id: `platform:${source}`,
    label: PLATFORM_LABELS[source].label,
    platform: source,
    placements: byPlatform.get(source) ?? [],
  }));

  // Ungrouped "other" presets read best last.
  groups.sort(
    (a, b) => Number(a.id === 'group:other') - Number(b.id === 'group:other')
  );

  cachedTree = [...platforms, ...groups];
  return cachedTree;
}

/** The tracked URL for one placement; placeholders resolve from `context`. */
export function buildPlacementUrl(input: {
  readonly url: string;
  readonly placement: UTMPlacement;
  readonly context: Partial<UTMContext>;
}): string {
  return buildUTMUrl({
    url: input.url,
    params: input.placement.preset.params,
    context: input.context,
  }).url;
}

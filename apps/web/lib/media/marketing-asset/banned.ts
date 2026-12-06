import bannedAssets from './banned-assets.json';

export interface BannedAssetConfig {
  /** Release or asset titles that may never ship. */
  readonly titles: readonly string[];
  /** Normalised fragments; any filename containing one is rejected. */
  readonly filenameFragments: readonly string[];
  /** Lowercase hex SHA-256 of banned file bytes. */
  readonly sha256: readonly string[];
}

export const BANNED_ASSETS: BannedAssetConfig = bannedAssets;

export function normalizeBannedKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/gu, '');
}

export interface BannedAssetInput {
  readonly fileName: string;
  readonly title?: string | null;
  readonly sha256: string;
}

/** Returns the human-readable reason an asset is banned, or null. */
export function findBannedAsset(
  input: BannedAssetInput,
  config: BannedAssetConfig = BANNED_ASSETS
): string | null {
  if (config.sha256.some(hash => hash.toLowerCase() === input.sha256)) {
    return 'file bytes match a banned asset';
  }
  const bannedTitles = new Set(config.titles.map(normalizeBannedKey));
  const stem = input.fileName.replace(/\.[^.]+$/u, '');
  for (const candidate of [input.title ?? '', stem]) {
    const key = normalizeBannedKey(candidate);
    if (key && bannedTitles.has(key)) {
      return `"${candidate}" is on the banned asset list`;
    }
  }
  const nameKey = normalizeBannedKey(input.fileName);
  const fragment = config.filenameFragments
    .map(normalizeBannedKey)
    .find(f => f && nameKey.includes(f));
  return fragment ? `file name contains banned fragment "${fragment}"` : null;
}

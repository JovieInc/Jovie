import type { LibraryReleaseAsset } from './library-data';

/**
 * Free-text search over Work rows (client side, over the rows already loaded).
 *
 * Every whitespace-separated term must match some searchable field (AND).
 * Matching ignores case and diacritics, so "beyonce" finds "Beyoncé".
 * Codes (UPC, ISRC) also match with separators stripped, so "USRC17607839"
 * finds "US-RC1-76-07839".
 */

export const LIBRARY_SEARCH_PARAM = 'q';

/** Longest query kept in state and in the URL. */
export const LIBRARY_SEARCH_MAX_LENGTH = 120;

function fold(value: string): string {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

function compactCode(value: string): string {
  return value.replace(/[^a-z0-9]/g, '');
}

export function normalizeLibrarySearchQuery(raw: string | null): string {
  if (!raw) return '';
  return raw.slice(0, LIBRARY_SEARCH_MAX_LENGTH);
}

export function libraryAssetSearchText(asset: LibraryReleaseAsset): string {
  const parts: Array<string | null | undefined> = [
    asset.title,
    asset.artist,
    asset.label,
    asset.distributor,
    asset.upc,
    asset.primaryIsrc,
    asset.releaseType.replaceAll('_', ' '),
    asset.productType,
    asset.description,
    ...asset.genres,
    ...(asset.relatedMerchTitles ?? []),
  ];
  return fold(parts.filter(Boolean).join('\n'));
}

export function createLibrarySearchPredicate(
  query: string
): (asset: LibraryReleaseAsset) => boolean {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return () => true;

  const cache = new WeakMap<LibraryReleaseAsset, string>();
  const textFor = (asset: LibraryReleaseAsset) => {
    let text = cache.get(asset);
    if (text === undefined) {
      const base = libraryAssetSearchText(asset);
      const codes = [asset.upc, asset.primaryIsrc]
        .filter((code): code is string => Boolean(code))
        .map(code => compactCode(fold(code)))
        .join('\n');
      text = codes ? `${base}\n${codes}` : base;
      cache.set(asset, text);
    }
    return text;
  };

  return asset => {
    const text = textFor(asset);
    return terms.every(term => text.includes(term));
  };
}

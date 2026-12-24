import type {
  ProductShotManifest,
  ProductShotManifestEntry,
} from './product-shot-types';
import productShotManifest from './product-shots.manifest.json';

export const PRODUCT_SHOT_MOBILE_SUFFIX = '--mobile';

export const PRODUCT_SHOT_DPR = 2;
export const PRODUCT_SHOT_PUBLIC_DIR = '/product-shots';

const MANIFEST = productShotManifest as ProductShotManifest;

export function getProductShotManifestEntry(
  id: string
): ProductShotManifestEntry | null {
  return Object.hasOwn(MANIFEST.shots, id) ? MANIFEST.shots[id] : null;
}

export function resolveRendered(
  fileId: string,
  entry: ProductShotManifestEntry
) {
  const version = entry.sourceHash.slice(0, 12);
  const base = `${PRODUCT_SHOT_PUBLIC_DIR}/${fileId}`;
  const dpr = entry.capture?.dpr ?? PRODUCT_SHOT_DPR;
  return {
    avif: `${base}.avif?v=${version}`,
    webp: `${base}.webp?v=${version}`,
    width: Math.round(entry.width / dpr),
    height: Math.round(entry.height / dpr),
  };
}

export function resolveMobile(id: string) {
  const fileId = `${id}${PRODUCT_SHOT_MOBILE_SUFFIX}`;
  const entry = getProductShotManifestEntry(fileId);
  if (!entry) {
    throw new Error(
      `Product shot ${fileId} has not been rendered; run pnpm --filter @jovie/web shots:render --only ${id}`
    );
  }
  return resolveRendered(fileId, entry);
}

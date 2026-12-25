import 'server-only';

import { createHash } from 'node:crypto';
import { put } from '@vercel/blob';
import sharp from 'sharp';
import type { RegionRect } from '@/lib/artboards/kit-board';
import {
  getBlobCommandOptions,
  isBlobStorageConfigured,
} from '@/lib/blob-config';
import { env } from '@/lib/env-server';
import { serverFetch } from '@/lib/http/server-fetch';
import type { KitCanonicalRef } from './element-manifest';
import type { ManifestWriter } from './kit-library.server';

/**
 * Blob storage for kit manifests and make-canon crops (JOV-17677). Paths are
 * content-addressed under the profile, so a stored file is never overwritten.
 */

const MAX_SOURCE_BYTES = 25 * 1024 * 1024;

async function store(path: string, body: Buffer | string, contentType: string) {
  if (!isBlobStorageConfigured()) {
    if (env.NODE_ENV === 'production')
      throw new TypeError('Blob storage not configured');
    return {
      storageKey: path,
      storageUrl: `https://blob.vercel-storage.com/${path}`,
    };
  }
  const blob = await put(path, body, {
    access: 'public',
    addRandomSuffix: false,
    allowOverwrite: false,
    cacheControlMaxAge: 31_536_000,
    contentType,
    ...getBlobCommandOptions(),
  });
  return { storageKey: blob.pathname, storageUrl: blob.url };
}

export const writeKitManifest: ManifestWriter = input =>
  store(
    `kits/${input.profileId}/elements/${input.elementId}/v${input.version}-${input.sha256}.json`,
    input.body,
    'application/json'
  );

/**
 * The canonical reference make-canon locks: the kept shot itself, or a crop
 * of it cut server-side from the stored image and saved as its own file.
 */
export async function canonRefFromKeptShot(input: {
  profileId: string;
  keptShot: { storageUrl: string; checksumSha256: string };
  crop: RegionRect | null;
}): Promise<KitCanonicalRef> {
  if (!input.crop) {
    return {
      url: input.keptShot.storageUrl,
      view: 'kept',
      sha256: input.keptShot.checksumSha256,
    };
  }
  const response = await serverFetch(input.keptShot.storageUrl, {
    timeoutMs: 10_000,
    context: 'Kit make-canon source image',
  });
  if (!response.ok)
    throw new Error(`Kept shot image unavailable (${response.status})`);
  const source = Buffer.from(await response.arrayBuffer());
  if (source.byteLength > MAX_SOURCE_BYTES)
    throw new Error('Kept shot image is too large');
  const image = sharp(source);
  const { width, height } = await image.metadata();
  if (!width || !height) throw new Error('Kept shot image has no size');
  const left = Math.floor(input.crop.x * width);
  const top = Math.floor(input.crop.y * height);
  const cropped = await image
    .extract({
      left,
      top,
      width: Math.max(
        1,
        Math.min(width - left, Math.round(input.crop.w * width))
      ),
      height: Math.max(
        1,
        Math.min(height - top, Math.round(input.crop.h * height))
      ),
    })
    .png()
    .toBuffer();
  const sha256 = createHash('sha256').update(cropped).digest('hex');
  const stored = await store(
    `kits/${input.profileId}/canon/${sha256}.png`,
    cropped,
    'image/png'
  );
  return { url: stored.storageUrl, view: 'crop', sha256 };
}

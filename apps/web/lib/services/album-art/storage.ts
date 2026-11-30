import 'server-only';

import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { list, put } from '@vercel/blob';
import {
  getBlobCommandOptions,
  isBlobStorageConfigured,
} from '@/lib/blob-config';
import { env } from '@/lib/env-server';
import { logger } from '@/lib/utils/logger';
import {
  ALBUM_ART_OBJECT_PREFIX,
  getAlbumArtR2PublicOrigin,
} from './public-origin';
import type { AlbumArtCandidate, AlbumArtManifest } from './types';

function fallbackBlobUrl(path: string): string {
  return `https://blob.vercel-storage.com/${path}`;
}

const IMAGE_CACHE_MAX_AGE = 60 * 60 * 24 * 365;

let r2Client: S3Client | undefined;

function getR2Writer() {
  const bucket = env.ALBUM_ART_R2_BUCKET?.trim();
  if (!bucket) return null;

  const accountId = env.ALBUM_ART_R2_ACCOUNT_ID?.trim();
  const accessKeyId = env.ALBUM_ART_R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.ALBUM_ART_R2_SECRET_ACCESS_KEY?.trim();
  const origin = getAlbumArtR2PublicOrigin();
  if (
    !accountId ||
    !/^[a-f0-9]{32}$/i.test(accountId) ||
    !accessKeyId ||
    !secretAccessKey ||
    !origin
  ) {
    throw new TypeError('Invalid album-art R2 storage configuration');
  }

  r2Client ??= new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: 'WHEN_REQUIRED',
  });
  return { bucket, origin, client: r2Client };
}

function r2ObjectUrl(origin: string, path: string): string {
  return `${origin}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

function sanitizeManifestForUpload(
  manifest: AlbumArtManifest
): AlbumArtManifest {
  return {
    ...manifest,
    prompt: null,
    candidates: manifest.candidates.map(candidate => ({
      ...candidate,
      prompt: null,
    })),
  };
}

async function uploadPublicBuffer(params: {
  readonly path: string;
  readonly buffer: Buffer;
  readonly contentType: string;
}): Promise<string> {
  const r2 = getR2Writer();
  if (r2) {
    await r2.client.send(
      new PutObjectCommand({
        Bucket: r2.bucket,
        Key: params.path,
        Body: params.buffer,
        ContentType: params.contentType,
        CacheControl:
          params.contentType === 'application/json'
            ? 'no-store'
            : `public, max-age=${IMAGE_CACHE_MAX_AGE}`,
      })
    );
    return r2ObjectUrl(r2.origin, params.path);
  }

  if (!isBlobStorageConfigured()) {
    if (env.NODE_ENV === 'production') {
      throw new TypeError('Blob storage not configured');
    }
    logger.warn(
      '[album-art] Blob storage not configured; returning development URL',
      {
        path: params.path,
      }
    );
    return fallbackBlobUrl(params.path);
  }

  const blob = await put(params.path, params.buffer, {
    access: 'public',
    ...getBlobCommandOptions(),
    contentType: params.contentType,
    cacheControlMaxAge: IMAGE_CACHE_MAX_AGE,
    addRandomSuffix: false,
  });

  if (!blob.url?.startsWith('https://')) {
    throw new TypeError('Invalid blob URL returned from storage');
  }

  return blob.url;
}

export async function uploadAlbumArtCandidate(params: {
  readonly profileId: string;
  readonly generationId: string;
  readonly candidateId: string;
  readonly fullRes: Buffer;
  readonly preview: Buffer;
}): Promise<{ readonly fullResUrl: string; readonly previewUrl: string }> {
  const basePath = `${ALBUM_ART_OBJECT_PREFIX}/${params.profileId}/${params.generationId}/${params.candidateId}`;
  const [fullResUrl, previewUrl] = await Promise.all([
    uploadPublicBuffer({
      path: `${basePath}.jpg`,
      buffer: params.fullRes,
      contentType: 'image/jpeg',
    }),
    uploadPublicBuffer({
      path: `${basePath}-preview.jpg`,
      buffer: params.preview,
      contentType: 'image/jpeg',
    }),
  ]);

  return { fullResUrl, previewUrl };
}

export async function uploadAlbumArtManifest(
  manifest: AlbumArtManifest
): Promise<string> {
  const path = `${ALBUM_ART_OBJECT_PREFIX}/${manifest.profileId}/${manifest.generationId}/manifest.json`;
  return uploadPublicBuffer({
    path,
    buffer: Buffer.from(
      JSON.stringify(sanitizeManifestForUpload(manifest)),
      'utf8'
    ),
    contentType: 'application/json',
  });
}

export async function fetchAlbumArtManifest(params: {
  readonly profileId: string;
  readonly generationId: string;
}): Promise<AlbumArtManifest> {
  const pathname = `${ALBUM_ART_OBJECT_PREFIX}/${params.profileId}/${params.generationId}/manifest.json`;
  const origin = getAlbumArtR2PublicOrigin();
  if (origin) {
    const response = await fetch(r2ObjectUrl(origin, pathname), {
      cache: 'no-store',
      redirect: 'error',
    });
    if (response.ok) return (await response.json()) as AlbumArtManifest;
    if (response.status !== 404) {
      throw new Error(
        `Generated artwork manifest read failed (${response.status})`
      );
    }
  }

  const url = isBlobStorageConfigured()
    ? ((
        await list({
          prefix: pathname,
          ...getBlobCommandOptions(),
          limit: 1,
        })
      ).blobs[0]?.url ?? fallbackBlobUrl(pathname))
    : fallbackBlobUrl(pathname);
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error('Generated artwork manifest not found');
  }
  return (await response.json()) as AlbumArtManifest;
}

export function findManifestCandidate(
  manifest: AlbumArtManifest,
  candidateId: string
): AlbumArtCandidate {
  const candidate = manifest.candidates.find(item => item.id === candidateId);
  if (!candidate) {
    throw new Error('Generated artwork candidate not found');
  }
  return candidate;
}

export async function fetchCandidateBuffer(
  candidate: AlbumArtCandidate
): Promise<Buffer> {
  const response = await fetch(candidate.fullResUrl, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error('Generated artwork image not found');
  }
  return Buffer.from(await response.arrayBuffer());
}

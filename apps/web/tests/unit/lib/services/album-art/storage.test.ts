import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildContentSecurityPolicy } from '@/lib/security/content-security-policy';
import {
  fetchAlbumArtManifest,
  fetchCandidateBuffer,
  uploadAlbumArtCandidate,
  uploadAlbumArtManifest,
} from '@/lib/services/album-art/storage';
import type { AlbumArtManifest } from '@/lib/services/album-art/types';

const { list, put, send } = vi.hoisted(() => ({
  list: vi.fn(),
  put: vi.fn(),
  send: vi.fn(),
}));

vi.mock('@vercel/blob', () => ({ list, put }));
vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: class {
    send = send;
  },
  PutObjectCommand: class {
    constructor(readonly input: unknown) {}
  },
}));
vi.mock('@/lib/blob-config', () => ({
  getBlobCommandOptions: () => ({ storeId: 'legacy-store' }),
  isBlobStorageConfigured: () => true,
}));

const origin = 'https://art.example.com';
const directory = 'artwork/generated/profile/generation';
const blobOrigin = 'https://legacy.public.blob.vercel-storage.com';
const candidate = {
  id: 'candidate',
  generationId: 'generation',
  styleId: 'neo_pop_collage',
  styleLabel: 'Neo Pop',
  previewUrl: `${origin}/${directory}/candidate-preview.jpg`,
  fullResUrl: `${origin}/${directory}/candidate.jpg`,
  generatedAt: '2026-11-30T00:00:00Z',
  provider: 'xai',
  model: 'test-model',
  releaseTitle: 'Release',
  artistName: 'Artist',
  prompt: 'private prompt',
} as const;
const manifest: AlbumArtManifest = {
  generationId: candidate.generationId,
  profileId: 'profile',
  releaseId: null,
  releaseTitle: candidate.releaseTitle,
  artistName: candidate.artistName,
  provider: candidate.provider,
  model: candidate.model,
  styleId: candidate.styleId,
  prompt: candidate.prompt,
  candidates: [candidate],
  createdAt: candidate.generatedAt,
};
const imageInput = {
  profileId: manifest.profileId,
  generationId: manifest.generationId,
  candidateId: candidate.id,
  fullRes: Buffer.from('full'),
  preview: Buffer.from('preview'),
};

describe('album-art storage', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('ALBUM_ART_R2_BUCKET', 'album-art');
    vi.stubEnv('ALBUM_ART_R2_ACCOUNT_ID', '0'.repeat(32));
    vi.stubEnv('ALBUM_ART_R2_ACCESS_KEY_ID', 'test-key');
    vi.stubEnv('ALBUM_ART_R2_SECRET_ACCESS_KEY', 'test-secret');
    vi.stubEnv('ALBUM_ART_R2_PUBLIC_ORIGIN', `${origin}/`);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('writes both JPEG variants with stable public URLs', async () => {
    await expect(uploadAlbumArtCandidate(imageInput)).resolves.toEqual({
      fullResUrl: candidate.fullResUrl,
      previewUrl: candidate.previewUrl,
    });
    for (const [name, body] of [
      ['candidate.jpg', imageInput.fullRes],
      ['candidate-preview.jpg', imageInput.preview],
    ]) {
      expect(send).toHaveBeenCalledWith({
        input: {
          Bucket: 'album-art',
          Key: `${directory}/${name}`,
          Body: body,
          ContentType: 'image/jpeg',
          CacheControl: 'public, max-age=31536000',
        },
      });
    }
    expect(put).not.toHaveBeenCalled();
  });

  it('writes a prompt-redacted manifest with caching disabled', async () => {
    const body = Buffer.from(
      JSON.stringify({
        ...manifest,
        prompt: null,
        candidates: [{ ...candidate, prompt: null }],
      })
    );
    await expect(uploadAlbumArtManifest(manifest)).resolves.toBe(
      `${origin}/${directory}/manifest.json`
    );
    expect(send).toHaveBeenCalledWith({
      input: {
        Bucket: 'album-art',
        Key: `${directory}/manifest.json`,
        Body: body,
        ContentType: 'application/json',
        CacheControl: 'no-store',
      },
    });
  });

  it('keeps writing to Blob when the R2 bucket is unset', async () => {
    vi.stubEnv('ALBUM_ART_R2_BUCKET', undefined);
    put.mockResolvedValue({ url: `${blobOrigin}/candidate.jpg` });
    await uploadAlbumArtCandidate(imageInput);
    expect(send).not.toHaveBeenCalled();
    expect(put).toHaveBeenCalledWith(
      `${directory}/candidate.jpg`,
      imageInput.fullRes,
      expect.objectContaining({ access: 'public', addRandomSuffix: false })
    );
  });

  it('rejects incomplete R2 configuration and failed writes', async () => {
    vi.stubEnv('ALBUM_ART_R2_ACCESS_KEY_ID', undefined);
    await expect(uploadAlbumArtManifest(manifest)).rejects.toThrow(
      'Invalid album-art R2 storage configuration'
    );
    vi.stubEnv('ALBUM_ART_R2_ACCESS_KEY_ID', 'test-key');
    send.mockRejectedValueOnce(new Error('R2 unavailable'));
    await expect(uploadAlbumArtManifest(manifest)).rejects.toThrow(
      'R2 unavailable'
    );
    expect(put).not.toHaveBeenCalled();
  });

  it('reads existing R2 generations after reverting writes to Blob', async () => {
    vi.stubEnv('ALBUM_ART_R2_BUCKET', undefined);
    fetchMock
      .mockResolvedValueOnce(Response.json(manifest))
      .mockResolvedValueOnce(new Response('image'));

    const result = await fetchAlbumArtManifest(manifest);
    expect(result).toEqual(manifest);
    await expect(fetchCandidateBuffer(candidate)).resolves.toEqual(
      Buffer.from('image')
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      `${origin}/${directory}/manifest.json`,
      { cache: 'no-store', redirect: 'error' }
    );
    expect(fetchMock).toHaveBeenNthCalledWith(2, candidate.fullResUrl, {
      cache: 'no-store',
    });
    expect(list).not.toHaveBeenCalled();
  });

  it('resolves legacy Blob manifests when R2 returns 404', async () => {
    const url = `${blobOrigin}/${directory}/manifest.json`;
    list.mockResolvedValue({ blobs: [{ url }] });
    fetchMock
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json(manifest));
    await expect(fetchAlbumArtManifest(manifest)).resolves.toEqual(manifest);
    expect(list).toHaveBeenCalledWith({
      prefix: `${directory}/manifest.json`,
      storeId: 'legacy-store',
      limit: 1,
    });
    expect(fetchMock).toHaveBeenLastCalledWith(url, { cache: 'no-store' });
  });

  it('surfaces R2 errors other than missing objects', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await expect(fetchAlbumArtManifest(manifest)).rejects.toThrow(
      'Generated artwork manifest read failed (503)'
    );
    expect(list).not.toHaveBeenCalled();
  });

  it('allows only the generated-artwork prefix in the image CSP', () => {
    const options = { nonce: 'test', isDev: false };
    const imageDirective = () =>
      buildContentSecurityPolicy(options)
        .split('; ')
        .find(directive => directive.startsWith('img-src '));
    expect(imageDirective()?.split(' ')).toContain(
      `${origin}/artwork/generated/`
    );
    expect(imageDirective()?.split(' ')).not.toContain(origin);
    vi.stubEnv('ALBUM_ART_R2_PUBLIC_ORIGIN', `${origin}/invalid-path`);
    expect(imageDirective()).not.toContain(origin);
  });
});

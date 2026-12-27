import { beforeEach, describe, expect, it, vi } from 'vitest';
import { privateBlobOptions } from './private-store';
import {
  explainPrivateUploadError,
  PRIVATE_UPLOAD_UNAVAILABLE,
  PrivateStorageUnavailable,
} from './private-upload';

const { env, request } = vi.hoisted(() => ({
  env: {
    PRIVATE_BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_example_fixture',
    VERCEL_API_TOKEN: 'fixture',
    BLOB_STORE_ID: 'store_shared',
    BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_other_fixture',
  },
  request: vi.fn(),
}));
vi.mock('@/lib/env-server', () => ({ env }));
vi.mock('@/lib/api-client/server', () => ({
  createWebApiClient: () => ({ request }),
}));

describe('private storage', () => {
  const store = { id: 'store_example', type: 'blob', access: 'private' };
  beforeEach(() => {
    request.mockReset();
    env.PRIVATE_BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_example_fixture';
  });
  it.each([
    '',
    'invalid',
    'vercel_blob_rw_shared_fixture',
    'vercel_blob_rw_other_different',
  ])('rejects missing, malformed or shared configuration (%s)', async token => {
    env.PRIVATE_BLOB_READ_WRITE_TOKEN = token;
    await expect(privateBlobOptions()).rejects.toThrow(
      PRIVATE_UPLOAD_UNAVAILABLE
    );
    expect(request).not.toHaveBeenCalled();
  });
  it.each([
    undefined,
    {},
    { ...store, access: 'public' },
    { ...store, id: 'store_different' },
    { ...store, type: 'other' },
  ])('rejects unverified destinations (%j)', async result => {
    request.mockResolvedValue({ status: 200, json: () => ({ store: result }) });
    await expect(privateBlobOptions()).rejects.toBeInstanceOf(
      PrivateStorageUnavailable
    );
  });
  it('refuses on provider failure without exposing details', async () => {
    request.mockRejectedValue(new Error('sensitive details'));
    await expect(privateBlobOptions()).rejects.toThrow(
      PRIVATE_UPLOAD_UNAVAILABLE
    );
  });
  it('binds the SDK credential to the verified private store', async () => {
    request.mockResolvedValue({ status: 200, json: () => ({ store }) });
    expect(await privateBlobOptions()).toEqual({
      token: env.PRIVATE_BLOB_READ_WRITE_TOKEN,
      access: 'private',
    });
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://api.vercel.com/v1/storage/stores/store_example',
      })
    );
  });
  it.each(['client token', 'presigned URL'])(
    'explains a refused %s to the browser',
    kind => {
      expect(() =>
        explainPrivateUploadError(new Error(`Failed to retrieve the ${kind}`))
      ).toThrow(PRIVATE_UPLOAD_UNAVAILABLE);
    }
  );
});

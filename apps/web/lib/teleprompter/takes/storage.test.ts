import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted((): Record<string, string | undefined> => ({}));
vi.mock('@/lib/env-server', () => ({ env }));

import {
  abortTakeUpload,
  completeTakeUpload,
  createTakeUpload,
  deleteTakeObjects,
  isTakeStorageConfigured,
  listTakeObjects,
  listTakeUploadParts,
  putTakeRecord,
  readTakeRecord,
  readTakeStoredSize,
  requireTakeStorage,
  signTakePartUploads,
  signTakePlayback,
  TakeStorageError,
} from './storage';
import { takeStorageOrigin } from './storage-origin';

const KEY = 'jovie/teleprompter/takes/user_1/take.webm';
const SETTINGS = {
  TELEPROMPTER_R2_ENDPOINT: 'https://account.r2.cloudflarestorage.com',
  TELEPROMPTER_R2_BUCKET: 'takes',
  TELEPROMPTER_R2_ACCESS_KEY_ID: 'access-key',
  TELEPROMPTER_R2_SECRET_ACCESS_KEY: 'secret-key',
};

function failure(status: number, code: string) {
  return new Response(`<Error><Code>${code}</Code></Error>`, { status });
}

describe('private take storage', () => {
  const fetchMock =
    vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
  const sent = (index = 0) => {
    const [url, init] = fetchMock.mock.calls[index] ?? ['', {}];
    return new Request(url, init);
  };

  beforeEach(() => {
    Object.assign(env, SETTINGS);
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('refuses everything while any one setting is missing', async () => {
    expect(isTakeStorageConfigured()).toBe(true);
    for (const name of Object.keys(SETTINGS)) {
      Object.assign(env, SETTINGS, { [name]: ' ' });
      expect(isTakeStorageConfigured()).toBe(false);
      expect(() => requireTakeStorage()).toThrow('take-storage-not-configured');
      await expect(readTakeStoredSize(KEY)).rejects.toMatchObject({
        code: 'take-storage-not-configured',
        status: 503,
      });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps only the host of the endpoint, and only over https', () => {
    expect(
      takeStorageOrigin(`${SETTINGS.TELEPROMPTER_R2_ENDPOINT}/takes`)
    ).toBe(SETTINGS.TELEPROMPTER_R2_ENDPOINT);
    expect(takeStorageOrigin('http://127.0.0.1:7070/takes')).toBe(
      'http://127.0.0.1:7070'
    );
    for (const value of [
      undefined,
      '',
      'account.r2.cloudflarestorage.com',
      'http://account.r2.cloudflarestorage.com',
    ]) {
      expect(takeStorageOrigin(value)).toBeNull();
    }
  });

  it('opens an upload with the content type the video keeps', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('<R><UploadId>id&amp;1</UploadId></R>')
    );
    expect(await createTakeUpload(KEY, 'video/webm')).toBe('id&1');
    expect(sent().method).toBe('POST');
    expect(sent().url).toBe(
      `https://account.r2.cloudflarestorage.com/takes/${KEY}?uploads=`
    );
    expect(sent().headers.get('content-type')).toBe('video/webm');
    expect(sent().headers.get('authorization')).toContain('AWS4-HMAC-SHA256');

    fetchMock.mockResolvedValueOnce(new Response('<R></R>'));
    await expect(createTakeUpload(KEY, 'video/webm')).rejects.toMatchObject({
      code: 'no-id',
    });
  });

  it('signs expiring links for one part or one video, without the secret', async () => {
    const [first, second] = await signTakePartUploads({
      key: KEY,
      uploadId: 'id-1',
      partCount: 2,
      expiresInSeconds: 600,
    });
    const playback = await signTakePlayback(KEY, 60);
    const query = (url: string | undefined) =>
      Object.fromEntries(new URL(url ?? '').searchParams);

    expect(query(first)).toMatchObject({
      partNumber: '1',
      uploadId: 'id-1',
      'X-Amz-Expires': '600',
      'X-Amz-Signature': expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(query(second)).toMatchObject({ partNumber: '2' });
    expect(new URL(playback).pathname).toBe(`/takes/${KEY}`);
    expect(query(playback)).toMatchObject({ 'X-Amz-Expires': '60' });
    expect([first, second, playback].join()).not.toContain('secret-key');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  const part = (number: number, size: number) =>
    `<Part><PartNumber>${number}</PartNumber><ETag>&quot;e${number}&quot;</ETag><Size>${size}</Size></Part>`;

  it('reads every page of the part list', async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          `<L><IsTruncated>true</IsTruncated><NextPartNumberMarker>1</NextPartNumberMarker>${part(1, 16)}</L>`
        )
      )
      .mockResolvedValueOnce(
        new Response(`<L><IsTruncated>false</IsTruncated>${part(2, 4)}</L>`)
      );
    expect(await listTakeUploadParts(KEY, 'id-1')).toEqual([
      { partNumber: 1, etag: '"e1"', size: 16 },
      { partNumber: 2, etag: '"e2"', size: 4 },
    ]);
    expect(new URL(sent(1).url).searchParams.get('part-number-marker')).toBe(
      '1'
    );
  });

  it('never returns a part list it could not read in full', async () => {
    const truncated = '<IsTruncated>true</IsTruncated>';
    for (const xml of [
      `<L>${part(1, 16)}</L>`,
      `<L>${truncated}${part(1, 16)}</L>`,
    ]) {
      fetchMock.mockResolvedValueOnce(new Response(xml));
      await expect(listTakeUploadParts(KEY, 'id-1')).rejects.toMatchObject({
        code: 'incomplete-list',
      });
    }
    fetchMock.mockResolvedValueOnce(
      new Response('<L><Part><PartNumber>1</PartNumber></Part></L>')
    );
    await expect(listTakeUploadParts(KEY, 'id-1')).rejects.toMatchObject({
      code: 'unreadable-part',
    });
  });

  it('joins exactly the given parts, in order', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<Result></Result>'));
    expect(
      await completeTakeUpload(KEY, 'id-1', [
        { partNumber: 2, etag: '"e2"', size: 4 },
        { partNumber: 1, etag: '"e1"', size: 16 },
      ])
    ).toBe(true);
    expect(await sent().text()).toBe(
      '<CompleteMultipartUpload><Part><PartNumber>1</PartNumber><ETag>&quot;e1&quot;</ETag></Part><Part><PartNumber>2</PartNumber><ETag>&quot;e2&quot;</ETag></Part></CompleteMultipartUpload>'
    );
  });

  it('reports a failed join, even one storage answers with 200', async () => {
    fetchMock.mockResolvedValueOnce(failure(400, 'InvalidPart'));
    await expect(completeTakeUpload(KEY, 'id-1', [])).rejects.toMatchObject({
      code: 'InvalidPart',
      status: 400,
    });
    fetchMock.mockResolvedValueOnce(failure(200, 'InternalError'));
    await expect(completeTakeUpload(KEY, 'id-1', [])).rejects.toMatchObject({
      code: 'InternalError',
    });
  });

  it('treats a finished or stopped upload as gone, but not a missing bucket', async () => {
    fetchMock.mockImplementation(async () => failure(404, 'NoSuchUpload'));
    expect(await listTakeUploadParts(KEY, 'id-1')).toBeNull();
    expect(await completeTakeUpload(KEY, 'id-1', [])).toBe(false);
    await expect(abortTakeUpload(KEY, 'id-1')).resolves.toBeUndefined();

    fetchMock.mockImplementation(async () => failure(404, 'NoSuchBucket'));
    for (const run of [
      () => listTakeUploadParts(KEY, 'id-1'),
      () => completeTakeUpload(KEY, 'id-1', []),
      () => abortTakeUpload(KEY, 'id-1'),
      () => readTakeRecord(KEY),
      () => deleteTakeObjects([KEY]),
    ]) {
      await expect(run()).rejects.toMatchObject({ code: 'NoSuchBucket' });
    }
  });

  it('writes and reads a record, and reports only a missing one as null', async () => {
    fetchMock.mockResolvedValueOnce(new Response(''));
    await putTakeRecord(KEY, '{"a":1}');
    expect(sent().method).toBe('PUT');
    expect(await sent().text()).toBe('{"a":1}');

    fetchMock.mockResolvedValueOnce(new Response('{"a":1}'));
    expect(await readTakeRecord(KEY)).toBe('{"a":1}');
    fetchMock.mockResolvedValueOnce(failure(404, 'NoSuchKey'));
    expect(await readTakeRecord(KEY)).toBeNull();
    fetchMock.mockResolvedValueOnce(failure(403, 'AccessDenied'));
    await expect(readTakeRecord(KEY)).rejects.toBeInstanceOf(TakeStorageError);
  });

  it('sends every write as a URL and a string, so its length is kept', async () => {
    fetchMock.mockImplementation(async () => new Response('<R></R>'));
    await putTakeRecord(KEY, '{"a":1}');
    await completeTakeUpload(KEY, 'id-1', []);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [url, init] of fetchMock.mock.calls) {
      expect(typeof url).toBe('string');
      expect(typeof init.body).toBe('string');
    }
  });

  it('reads the stored size of exactly one key', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, { headers: { 'content-length': '20' } })
    );
    expect(await readTakeStoredSize(KEY)).toEqual({ size: 20 });
    expect(sent().method).toBe('HEAD');
    fetchMock.mockResolvedValueOnce(new Response(null));
    expect(await readTakeStoredSize(KEY)).toEqual({ size: null });
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
    expect(await readTakeStoredSize(KEY)).toBeNull();
    for (const status of [401, 403]) {
      fetchMock.mockResolvedValueOnce(new Response(null, { status }));
      await expect(readTakeStoredSize(KEY)).rejects.toMatchObject({ status });
    }
    fetchMock.mockRejectedValueOnce(new DOMException('slow', 'TimeoutError'));
    await expect(readTakeStoredSize(KEY)).rejects.toThrow('slow');
  });

  it('tries a storage fault again before giving up', async () => {
    fetchMock.mockImplementation(async () => failure(503, 'SlowDown'));
    await expect(readTakeRecord(KEY)).rejects.toMatchObject({
      status: 503,
      code: 'SlowDown',
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('deletes every key, and fails when one could not be deleted', async () => {
    const keys = Array.from({ length: 12 }, (_, index) => `${KEY}-${index}`);
    fetchMock.mockImplementation(async () => new Response(null));
    await deleteTakeObjects(keys);
    expect(
      fetchMock.mock.calls.map(([url]) => new URL(url).pathname).sort()
    ).toEqual(keys.map(key => `/takes/${key}`).sort());

    fetchMock.mockImplementation(async url =>
      url.endsWith('-3') ? failure(403, 'AccessDenied') : new Response(null)
    );
    await expect(deleteTakeObjects(keys)).rejects.toMatchObject({
      status: 403,
    });
    fetchMock.mockImplementation(async () => failure(404, 'NoSuchKey'));
    await expect(deleteTakeObjects(keys)).resolves.toBeUndefined();
  });

  it('lists objects a page at a time', async () => {
    const entry =
      '<Contents><Key>a&amp;b.webm</Key><Size>5</Size><LastModified>2026-11-07T23:00:00.000Z</LastModified></Contents>';
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          `<L><IsTruncated>true</IsTruncated><NextContinuationToken>next</NextContinuationToken>${entry}</L>`
        )
      )
      .mockResolvedValueOnce(
        new Response('<L><IsTruncated>false</IsTruncated></L>')
      )
      .mockResolvedValueOnce(
        new Response('<L><Contents><Key>a</Key></Contents></L>')
      );
    expect(await listTakeObjects({ prefix: 'p/', limit: 1 })).toEqual({
      objects: [
        {
          key: 'a&b.webm',
          size: 5,
          uploadedAt: new Date('2026-11-07T23:00:00.000Z'),
        },
      ],
      cursor: 'next',
    });
    expect(await listTakeObjects({ prefix: 'p/', cursor: 'next' })).toEqual({
      objects: [],
    });
    expect(Object.fromEntries(new URL(sent(1).url).searchParams)).toEqual({
      'list-type': '2',
      prefix: 'p/',
      'max-keys': '1000',
      'continuation-token': 'next',
    });
    await expect(listTakeObjects({ prefix: 'p/' })).rejects.toMatchObject({
      code: 'unreadable-entry',
    });
  });

  it('puts no address, key or credential in its errors', async () => {
    fetchMock.mockResolvedValueOnce(failure(403, 'AccessDenied'));
    const error = await readTakeRecord(KEY).catch(caught => caught);
    expect(JSON.stringify([error.message, { ...error }])).toBe(
      JSON.stringify([
        'take storage read-record failed: 403 AccessDenied',
        {
          operation: 'read-record',
          status: 403,
          code: 'AccessDenied',
          name: 'TakeStorageError',
        },
      ])
    );
  });
});

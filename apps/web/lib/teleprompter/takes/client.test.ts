import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  deleteTeleprompterTakeClient,
  resolveTakeContentType,
  setTeleprompterTakeKeptClient,
  uploadTeleprompterTake,
} from './client';

const TAKE_ID = '0b1e2c3d-4f50-4a6b-8c7d-9e0f1a2b3c4d';
const summary = { takeId: TAKE_ID, kept: true };

function respond(status: number, body: unknown) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const SERVER_PATH = `jovie/teleprompter/takes/app-user-1/${TAKE_ID}.webm`;
const UPLOAD_INTENT_ID = '7a3a7d51-622a-4ad8-b4b0-75070d59fbe3';
const TOKEN_PATH = '/api/teleprompter/takes/upload-token';
const metadata = {
  durationMs: 1000,
  takeNumber: 1,
  title: 'Intro',
  kind: 'promo',
  source: 'script',
} as const;

describe('teleprompter take client', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  /** Answers the app's own routes. Part and save answers come from the test. */
  function serve(answers: {
    part?: (url: string, init: RequestInit) => Promise<Response>;
    save?: () => Response;
  }) {
    const stored = new Map<string, string>();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith('https://takes.test/')) {
        if (answers.part) return answers.part(url, init ?? {});
        stored.set(url, await (init?.body as Blob).text());
        return respond(200, '');
      }
      if (url.startsWith(`${TOKEN_PATH}?contentType`)) {
        return respond(200, {
          pathname: SERVER_PATH,
          takeId: TAKE_ID,
          uploadIntentId: UPLOAD_INTENT_ID,
        });
      }
      if (url.startsWith(TOKEN_PATH)) {
        const { byteSize } = JSON.parse(String(init?.body));
        return respond(200, {
          partBytes: 2,
          partUrls: Array.from(
            { length: Math.ceil(byteSize / 2) },
            (_, index) => `https://takes.test/part-${index + 1}`
          ),
        });
      }
      return answers.save?.() ?? respond(201, { take: summary });
    });
    return stored;
  }

  const callsTo = (prefix: string) =>
    fetchMock.mock.calls.filter(([url]) => String(url).startsWith(prefix));

  it('keeps supported recorder types and falls back to webm', () => {
    expect(resolveTakeContentType('video/mp4;codecs=avc1')).toBe('video/mp4');
    expect(resolveTakeContentType('video/webm;codecs=vp9')).toBe('video/webm');
    expect(resolveTakeContentType('')).toBe('video/webm');
  });

  it('sends each part to its own signed link, then saves the metadata', async () => {
    const stored = serve({});
    const blob = new Blob(['abcde'], { type: 'video/webm' });

    expect(await uploadTeleprompterTake({ blob, metadata })).toEqual(summary);

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `${TOKEN_PATH}?contentType=video%2Fwebm`
    );
    const [startUrl, start] = fetchMock.mock.calls[1] ?? [];
    expect(startUrl).toBe(`${TOKEN_PATH}?uploadIntentId=${UPLOAD_INTENT_ID}`);
    expect(JSON.parse(start.body)).toEqual({
      pathname: SERVER_PATH,
      byteSize: 5,
    });
    expect(Object.fromEntries(stored)).toEqual({
      'https://takes.test/part-1': 'ab',
      'https://takes.test/part-2': 'cd',
      'https://takes.test/part-3': 'e',
    });
    const [saveUrl, save] = fetchMock.mock.calls.at(-1) ?? [];
    expect(saveUrl).toBe('/api/teleprompter/takes');
    expect(JSON.parse(save.body)).toEqual({
      ...metadata,
      takeId: TAKE_ID,
      uploadIntentId: UPLOAD_INTENT_ID,
      contentType: 'video/webm',
      byteSize: 5,
    });
  });

  it('sends a part again after a dropped connection or a storage fault', async () => {
    vi.useFakeTimers();
    let attempt = 0;
    serve({
      part: async () => {
        attempt += 1;
        if (attempt === 1) throw new TypeError('Failed to fetch');
        return respond(attempt === 2 ? 503 : 200, '');
      },
    });
    const upload = uploadTeleprompterTake({
      blob: new Blob(['a'], { type: 'video/webm' }),
      metadata,
    });
    await vi.runAllTimersAsync();
    expect(await upload).toEqual(summary);
    expect(attempt).toBe(3);
  });

  it('gives up at once on a refused part, and never saves it', async () => {
    serve({ part: async () => respond(403, '') });
    await expect(
      uploadTeleprompterTake({
        blob: new Blob(['a'], { type: 'video/webm' }),
        metadata,
      })
    ).rejects.toThrow('take-upload-failed-403');
    expect(callsTo('https://takes.test/')).toHaveLength(1);
    expect(callsTo('/api/teleprompter/takes').at(-1)?.[0]).toContain(
      'uploadIntentId='
    );
  });

  it('retries a failed save without uploading the video again', async () => {
    const answers = [
      respond(500, { error: 'take-record-write-failed' }),
      respond(201, { take: summary }),
    ];
    serve({ save: () => answers.shift() ?? respond(500, {}) });
    const blob = new Blob(['a'], { type: 'video/webm' });

    await expect(uploadTeleprompterTake({ blob, metadata })).rejects.toThrow(
      'take-record-write-failed'
    );
    expect(await uploadTeleprompterTake({ blob, metadata })).toEqual(summary);
    expect(callsTo('https://takes.test/')).toHaveLength(1);
  });

  it.each([409, 413, 422])(
    'uploads again after the save is refused for good with %i',
    async status => {
      const answers = [respond(status, { error: 'refused' })];
      serve({
        save: () => answers.shift() ?? respond(201, { take: summary }),
      });
      const blob = new Blob(['a'], { type: 'video/webm' });

      await expect(uploadTeleprompterTake({ blob, metadata })).rejects.toThrow(
        'refused'
      );
      expect(await uploadTeleprompterTake({ blob, metadata })).toEqual(summary);
      expect(callsTo('https://takes.test/')).toHaveLength(2);
    }
  );

  it('marks a take kept and deletes it', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, { take: summary }));
    expect(await setTeleprompterTakeKeptClient(TAKE_ID, true)).toEqual(summary);

    fetchMock.mockResolvedValueOnce(respond(200, { ok: true }));
    await deleteTeleprompterTakeClient(TAKE_ID);
    expect(fetchMock).toHaveBeenLastCalledWith(
      `/api/teleprompter/takes/${TAKE_ID}`,
      { method: 'DELETE' }
    );
  });

  it('throws the server error code, or the status when the body is not JSON', async () => {
    fetchMock.mockResolvedValueOnce(respond(404, { error: 'take-not-found' }));
    await expect(setTeleprompterTakeKeptClient(TAKE_ID, false)).rejects.toThrow(
      'take-not-found'
    );

    fetchMock.mockResolvedValueOnce(respond(502, 'bad gateway'));
    await expect(deleteTeleprompterTakeClient(TAKE_ID)).rejects.toThrow(
      'take-request-failed-502'
    );
  });
});

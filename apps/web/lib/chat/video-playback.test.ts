// @vitest-environment node

import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { promisify } from 'node:util';
import { get, put } from '@vercel/blob';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChatVideoPlaybackUrl } from './video-playback';

vi.mock('@vercel/blob', { spy: true });
vi.mock('server-only', () => ({}));
vi.mock('@/lib/blob-config', () => ({ getBlobCommandOptions: () => ({}) }));
vi.mock('@/lib/rate-limit/rate-limiter', () => ({
  createRateLimiter: () => ({ limit: async () => ({ success: true }) }),
}));

const cache = vi.hoisted(() => new Map<string, string>());
vi.mock('@/lib/redis', () => ({
  getRedis: () => ({
    get: async (key: string) => cache.get(key),
    set: async (key: string, value: string) => cache.set(key, value),
  }),
}));

const run = promisify(execFile);
const ffmpeg =
  process.platform === 'linux'
    ? join(process.cwd(), 'node_modules/.cache/jovie-chat-ffmpeg/ffmpeg')
    : 'ffmpeg';
const playbackUrl = 'https://test.public.blob.vercel-storage.com/playback.mp4';

afterEach(() => {
  vi.restoreAllMocks();
  cache.clear();
});

describe('chat video playback encoding', () => {
  it.each([
    {
      format: 'mov',
      videoCodec: ['libkvazaar'],
      audioCodec: 'aac',
    },
    { format: 'avi', videoCodec: ['mpeg4'], audioCodec: 'pcm_s16le' },
  ] as const)(
    'makes a fast-start H.264/AAC MP4 from $format',
    async ({ format, videoCodec, audioCodec }) => {
      const directory = await mkdtemp(join(tmpdir(), 'chat-video-test-'));
      try {
        const input = join(directory, `clip.${format}`);
        const output = join(directory, 'playback.mp4');
        await run(ffmpeg, [
          '-hide_banner',
          '-loglevel',
          'error',
          '-f',
          'lavfi',
          '-i',
          'color=size=64x64:duration=0.24:rate=25',
          '-f',
          'lavfi',
          '-i',
          'sine=frequency=440:duration=0.24',
          '-c:v',
          ...videoCodec,
          '-threads',
          '1',
          '-c:a',
          audioCodec,
          input,
        ]);
        const sourceBytes = await readFile(input);
        const url = `https://test.public.blob.vercel-storage.com/clip.${format}`;

        let bytes = Buffer.alloc(0);
        vi.mocked(put).mockImplementationOnce(async (pathname, body) => {
          bytes = Buffer.from(await buffer(body as Readable));
          return {
            url: playbackUrl,
            downloadUrl: playbackUrl,
            pathname,
            contentType: 'video/mp4',
            contentDisposition: 'inline',
            etag: 'test-etag',
          };
        });

        const source = {
          pathname: `jovie/files/chat/owner/clip.${format}`,
          url,
          sizeBytes: sourceBytes.length,
          contentType: format === 'mov' ? 'video/quicktime' : 'video/x-msvideo',
          canonicalMimeType:
            format === 'mov' ? 'video/quicktime' : 'video/x-msvideo',
          formatId: format,
          bytesInspected: 4096,
          latencyMs: 1,
        };
        vi.mocked(get).mockResolvedValueOnce({
          statusCode: 200,
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue(sourceBytes);
              controller.close();
            },
          }),
          headers: new Headers(),
          blob: {
            ...source,
            size: source.sizeBytes,
            downloadUrl: url,
            uploadedAt: new Date(0),
            contentDisposition: 'inline',
            cacheControl: 'public',
            etag: 'source-etag',
          },
        });
        await expect(createChatVideoPlaybackUrl(source, 'owner')).resolves.toBe(
          playbackUrl
        );
        const writtenPath = vi.mocked(put).mock.calls[0]?.[0];
        expect(writtenPath).toMatch(
          /^jovie\/chat-playback\/v1\/[a-f0-9]+\/clip\.mp4$/
        );
        expect(get).toHaveBeenCalledExactlyOnceWith(source.pathname, {
          access: 'public',
          abortSignal: expect.any(AbortSignal),
        });
        expect(put).toHaveBeenCalledWith(
          writtenPath,
          expect.anything(),
          expect.objectContaining({ cacheControlMaxAge: 31_536_000 })
        );
        await expect(createChatVideoPlaybackUrl(source, 'owner')).resolves.toBe(
          playbackUrl
        );
        expect(put).toHaveBeenCalledTimes(1);
        expect(get).toHaveBeenCalledTimes(1);

        expect(bytes.subarray(4, 8).toString()).toBe('ftyp');
        expect(bytes.indexOf('avc1')).toBeGreaterThan(0);
        expect(bytes.indexOf('mp4a')).toBeGreaterThan(0);
        expect(bytes.indexOf('moov')).toBeGreaterThan(0);
        expect(bytes.indexOf('mdat')).toBeGreaterThan(bytes.indexOf('moov'));
        await writeFile(output, bytes);
        await run(ffmpeg, [
          '-v',
          'error',
          '-xerror',
          '-i',
          output,
          '-f',
          'null',
          '-',
        ]);
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    }
  );
});

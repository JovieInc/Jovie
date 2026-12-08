import 'server-only';

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { get, put } from '@vercel/blob';
import { getBlobCommandOptions } from '@/lib/blob-config';
import type { VerifiedFileBlob } from '@/lib/media/file-blob-verifier';
import { createRateLimiter } from '@/lib/rate-limit/rate-limiter';
import type { RateLimitConfig } from '@/lib/rate-limit/types';
import { getRedis } from '@/lib/redis';

const execFileAsync = promisify(execFile);
function chatFfmpegPath(): string {
  if (process.platform !== 'linux') return 'ffmpeg';
  return join(
    process.cwd(),
    process.env.NODE_ENV === 'production'
      ? 'runtime-data/chat-ffmpeg/ffmpeg'
      : 'node_modules/.cache/jovie-chat-ffmpeg/ffmpeg'
  );
}
const MAX_TRANSCODE_BYTES = 64 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 96 * 1024 * 1024;
const TRANSCODE_TIMEOUT_MS = 35_000;
const PLAYBACK_CDN_TTL_SECONDS = 60 * 60 * 24 * 365;
const CONFIRMATION_CACHE_TTL_SECONDS = 60 * 60 * 24 * 7;

// Keep the request-time encoder within a shared CPU budget across instances.
const transcodeBudget = {
  name: 'Chat video playback',
  prefix: 'chat-video-playback',
  limit: 10,
  window: '1 m',
  algorithm: 'fixed-window',
  trafficClass: 'authenticated',
  analytics: false,
  requireRedis: true,
} satisfies RateLimitConfig;
const transcodeLimiter = createRateLimiter(transcodeBudget);
const globalTranscodeLimiter = createRateLimiter({
  ...transcodeBudget,
  prefix: 'chat-video-playback-global',
  limit: 30,
});

async function downloadSource(
  source: VerifiedFileBlob,
  destination: string,
  signal: AbortSignal
): Promise<void> {
  const response = await get(source.pathname, {
    ...getBlobCommandOptions(),
    access: 'public',
    abortSignal: signal,
  });
  if (response?.statusCode !== 200) {
    throw new Error('Chat video source could not be read');
  }
  let bytes = 0;
  const sizeGuard = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      bytes += chunk.length;
      if (bytes > source.sizeBytes) {
        callback(new Error('Chat video source exceeded its verified size'));
        return;
      }
      callback(null, chunk);
    },
  });
  await pipeline(response.stream, sizeGuard, createWriteStream(destination), {
    signal,
  });
  if (bytes !== source.sizeBytes) {
    throw new Error('Chat video source does not match its verified size');
  }
}

async function encodeChatVideo(
  binary: string,
  input: string,
  output: string,
  format: 'avi' | 'mov',
  signal: AbortSignal
): Promise<void> {
  await execFileAsync(
    binary,
    [
      '-nostdin',
      '-hide_banner',
      '-loglevel',
      'error',
      '-xerror',
      '-abort_on',
      'empty_output_stream',
      '-protocol_whitelist',
      'file',
      '-f',
      format,
      '-max_pixels',
      '24000000',
      '-threads',
      '1',
      '-i',
      input,
      '-map',
      '0:V:0',
      '-map',
      '0:a:0?',
      '-map_metadata',
      '-1',
      '-map_chapters',
      '-1',
      '-filter_threads',
      '1',
      '-vf',
      'scale=w=min(1920\\,iw):h=min(1080\\,ih):force_original_aspect_ratio=decrease:force_divisible_by=2',
      '-c:v',
      'libopenh264',
      '-threads',
      '2',
      '-pix_fmt',
      'yuv420p',
      '-b:v',
      '4M',
      '-c:a',
      'aac',
      '-ac',
      '2',
      '-b:a',
      '128k',
      '-movflags',
      '+faststart',
      '-fs',
      String(MAX_OUTPUT_BYTES),
      output,
    ],
    {
      env: { NODE_ENV: 'production', PATH: process.env.PATH },
      signal,
      killSignal: 'SIGKILL',
      maxBuffer: 64 * 1024,
    }
  );
  const { size } = await stat(output);
  if (size === 0 || size >= MAX_OUTPUT_BYTES) {
    throw new Error('Chat video playback copy exceeded its output budget');
  }
}

export async function createChatVideoPlaybackUrl(
  source: VerifiedFileBlob,
  userId: string
): Promise<string | null> {
  const format = source.formatId;
  if (
    (format !== 'mov' && format !== 'avi') ||
    source.sizeBytes > MAX_TRANSCODE_BYTES
  ) {
    return null;
  }

  // Keep derived objects outside the prefix that client upload tokens can write.
  const digest = createHash('sha256').update(source.pathname).digest('hex');
  const fileName = basename(source.pathname).replace(/\.[^.]+$/, '');
  const pathname = `jovie/chat-playback/v1/${digest}/${fileName}.mp4`;
  const cacheKey = `chat-video-playback:v1:${digest}`;
  const redis = getRedis();
  const cachedUrl = await redis?.get<string>(cacheKey).catch(() => null);
  if (cachedUrl) return cachedUrl;

  const limit = await transcodeLimiter.limit(userId);
  if (!limit.success) return null;
  const globalLimit = await globalTranscodeLimiter.limit('all');
  if (!globalLimit.success) return null;

  const signal = AbortSignal.timeout(TRANSCODE_TIMEOUT_MS);
  const directory = await mkdtemp(join(tmpdir(), 'chat-video-'));
  try {
    const input = join(directory, 'source');
    const output = join(directory, 'playback.mp4');
    await downloadSource(source, input, signal);
    await encodeChatVideo(chatFfmpegPath(), input, output, format, signal);
    const stream = createReadStream(output);
    try {
      const blob = await put(pathname, stream, {
        ...getBlobCommandOptions(),
        access: 'public',
        contentType: 'video/mp4',
        cacheControlMaxAge: PLAYBACK_CDN_TTL_SECONDS,
        allowOverwrite: true,
        abortSignal: signal,
        multipart: true,
      });
      await redis
        ?.set(cacheKey, blob.url, { ex: CONFIRMATION_CACHE_TTL_SECONDS })
        .catch(() => null);
      return blob.url;
    } finally {
      stream.destroy();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

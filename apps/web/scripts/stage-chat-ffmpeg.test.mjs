// @vitest-environment node

import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CHAT_FFMPEG_BROTLI_QUALITY,
  CHAT_FFMPEG_RELEASE,
  compressChatFfmpeg,
  stageChatFfmpeg,
  stageRuntimePayload,
} from './stage-chat-ffmpeg.mjs';

const created = [];

function workspace() {
  const root = mkdtempSync(join(tmpdir(), 'stage-chat-ffmpeg-'));
  created.push(root);
  return root;
}

afterEach(() => {
  while (created.length > 0) {
    rmSync(created.pop(), { recursive: true, force: true });
  }
});

describe('chat ffmpeg staging', () => {
  it('compresses the encoder once and keeps it when the digest is unchanged', async () => {
    const root = workspace();
    const digest = createHash('sha256').update('encoder').digest('hex');
    writeFileSync(join(root, 'ffmpeg'), 'encoder');

    await compressChatFfmpeg(root, digest);
    const payload = join(root, 'ffmpeg.br');
    expect(brotliDecompressSync(readFileSync(payload)).toString()).toBe(
      'encoder'
    );

    // Same digest: the payload is reused, not rewritten.
    writeFileSync(join(root, 'ffmpeg'), 'encoder-changed');
    await compressChatFfmpeg(root, digest);
    expect(brotliDecompressSync(readFileSync(payload)).toString()).toBe(
      'encoder'
    );

    // A new digest recompresses from the current binary.
    const nextDigest = createHash('sha256')
      .update('encoder-changed')
      .digest('hex');
    await compressChatFfmpeg(root, nextDigest);
    expect(brotliDecompressSync(readFileSync(payload)).toString()).toBe(
      'encoder-changed'
    );
  });

  it('keeps encoder compression inside the per-build time budget', () => {
    // Quality 9 spent ~20 s of every Next build on this step (JOV-17605).
    expect(CHAT_FFMPEG_BROTLI_QUALITY).toBeLessThanOrEqual(5);
  });

  it('stages only the payload next to the license, never the raw binary', async () => {
    const root = workspace();
    for (const file of [
      'ffmpeg',
      'ffmpeg.br',
      'ffmpeg.sha256',
      'LICENSE.txt',
      'SOURCE.txt',
    ]) {
      writeFileSync(join(root, file), file);
    }
    const staged = join(workspace(), 'runtime-data', 'chat-ffmpeg');
    mkdirSync(join(staged, 'stale'), { recursive: true });
    writeFileSync(join(staged, 'stale', 'ffmpeg'), 'stale');

    stageRuntimePayload(root, staged);
    expect(readFileSync(join(staged, 'ffmpeg.br'), 'utf8')).toBe('ffmpeg.br');
    expect(readFileSync(join(staged, 'ffmpeg.sha256'), 'utf8')).toBe(
      'ffmpeg.sha256'
    );
    expect(() => readFileSync(join(staged, 'ffmpeg'))).toThrow();
    expect(() => readFileSync(join(staged, 'stale', 'ffmpeg'))).toThrow();
  });

  it('pins a month-end build, which the publisher keeps for two years', () => {
    // Daily builds expire after 14 days; the Dec 8 daily pin 404ed every cold
    // install and held every production promotion (JOV-7973).
    const [, year, month, day] =
      CHAT_FFMPEG_RELEASE.match(/^autobuild-(\d{4})-(\d{2})-(\d{2})-/) ?? [];
    expect(year).toBeDefined();
    const lastDay = new Date(Date.UTC(Number(year), Number(month), 0));
    expect(Number(day)).toBe(lastDay.getUTCDate());
  });

  it('keeps install and build going when the upstream archive is gone', async () => {
    const cache = join(workspace(), 'cache');
    const runtime = join(workspace(), 'runtime-data', 'chat-ffmpeg');
    mkdirSync(runtime, { recursive: true });
    writeFileSync(join(runtime, 'ffmpeg.br'), 'stale payload');
    const warnings = [];
    const options = {
      platform: 'linux',
      arch: 'x64',
      cache,
      runtime,
      // Isolated from the shared archive cache, which CI's own install fills.
      releaseCache: join(workspace(), 'releases'),
      download: () => ({
        ok: false,
        status: '404',
        error: 'release download exit 22 (last HTTP 404)',
      }),
      warn: message => warnings.push(message),
    };

    // Cold dependency install (postinstall).
    await expect(stageChatFfmpeg(['node'], options)).resolves.toBeUndefined();
    // Core web build.
    await expect(
      stageChatFfmpeg(['node', '--runtime'], options)
    ).resolves.toBeUndefined();

    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('last HTTP 404');
    // No stale payload ships against a pin it no longer matches.
    expect(() => readFileSync(join(runtime, 'ffmpeg.br'))).toThrow();
  });

  it('still fails when the downloaded archive does not match its pin', async () => {
    await expect(
      stageChatFfmpeg(['node'], {
        platform: 'linux',
        arch: 'x64',
        cache: join(workspace(), 'cache'),
        runtime: join(workspace(), 'runtime'),
        releaseCache: join(workspace(), 'releases'),
        download: () => ({ ok: true, bytes: Buffer.from('not ffmpeg') }),
        warn: () => {},
      })
    ).rejects.toThrow('does not match its pinned checksum');
  });
});

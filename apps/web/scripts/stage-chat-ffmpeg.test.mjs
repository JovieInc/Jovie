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
  compressChatFfmpeg,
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
});

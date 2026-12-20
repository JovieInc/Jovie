import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { constants, createBrotliCompress } from 'node:zlib';
import { downloadCachedReleaseAsset } from '../../../scripts/lib/github-release-asset.mjs';

const release = 'autobuild-2026-12-08-12-40';
const builds = {
  x64: {
    target: 'linux64',
    digest: 'd54231b9c818d66482ca473882488eb4d9b955a3a744659d0f93138f532589db',
  },
  arm64: {
    target: 'linuxarm64',
    digest: '80b72d23cb47ef1e6a9e72cdf1e72cb148d796cc5d6b2a4536191dff4f51c49f',
  },
};
// The standalone LGPL encoder is 136 MB. Shipping it verbatim inside apps/web
// traces it into every server function, because Turbopack expands this app
// directory, and Vercel rejects any function that reaches 250 MB (JOV-7973).
// Ship a 49.5 MB Brotli payload the confirm route materializes into /tmp on
// first use.
const PAYLOAD = 'ffmpeg.br';
// Every CI and Vercel build recompresses the encoder, so quality is a build
// time budget. Measured on the 136 MB encoder (4 vCPU): quality 9 took 21.6 s
// for 51.9 MB; quality 5 takes 3.6 s for 53.4 MB and decompresses faster
// (JOV-17605).
export const CHAT_FFMPEG_BROTLI_QUALITY = 5;
const DIGEST = 'ffmpeg.sha256';

export async function stageChatFfmpeg(argv = process.argv) {
  if (process.platform !== 'linux') return;
  const build =
    process.arch === 'x64' || process.arch === 'arm64'
      ? builds[process.arch]
      : null;
  if (!build)
    throw new Error(`Unsupported Linux FFmpeg architecture: ${process.arch}`);

  const cache = join(import.meta.dirname, '../node_modules/.cache');
  const target = join(cache, 'jovie-chat-ffmpeg');
  const stamp = join(target, build.digest);
  if (!existsSync(stamp) || !existsSync(join(target, 'ffmpeg'))) {
    installChatFfmpeg(cache, target, stamp, build);
  }
  if (!argv.includes('--runtime')) return;
  const binaryDigest = createHash('sha256')
    .update(readFileSync(join(target, 'ffmpeg')))
    .digest('hex');
  writeFileSync(join(target, DIGEST), `${binaryDigest}\n`);
  await compressChatFfmpeg(target, binaryDigest);
  stageRuntimePayload(target);
}

/**
 * Stage only the compressed payload where the confirm route traces it. The
 * 136 MB binary itself must never land inside apps/web: Turbopack expands this
 * app directory, so a verbatim copy rode into every server function and pushed
 * api/chat and app/admin/ops past Vercel's 250 MB package limit (JOV-7973).
 */
export function stageRuntimePayload(
  target,
  runtime = join(import.meta.dirname, '../runtime-data/chat-ffmpeg')
) {
  rmSync(runtime, { recursive: true, force: true });
  mkdirSync(runtime, { recursive: true });
  for (const file of [PAYLOAD, DIGEST, 'LICENSE.txt', 'SOURCE.txt']) {
    cpSync(join(target, file), join(runtime, file));
  }
}

/**
 * @param {string} target
 * @param {string} digest
 */
export async function compressChatFfmpeg(target, digest) {
  const payload = join(target, PAYLOAD);
  const stamp = `${payload}.stamp`;
  const raw = join(target, 'ffmpeg');
  if (
    existsSync(payload) &&
    existsSync(stamp) &&
    readFileSync(stamp, 'utf8').trim() === digest
  ) {
    return;
  }
  rmSync(payload, { force: true });
  await pipeline(
    createReadStream(raw),
    createBrotliCompress({
      params: {
        [constants.BROTLI_PARAM_QUALITY]: CHAT_FFMPEG_BROTLI_QUALITY,
        [constants.BROTLI_PARAM_SIZE_HINT]: statSync(raw).size,
      },
    }),
    createWriteStream(payload)
  );
  writeFileSync(stamp, `${digest}\n`);
}

/**
 * @param {string} cache
 * @param {string} target
 * @param {string} stamp
 * @param {{ target: string, digest: string }} build
 */
function installChatFfmpeg(cache, target, stamp, build) {
  // This standalone LGPL build uses OpenH264 for AVC and includes its license.
  const asset = `ffmpeg-n8.1.4-6-gb017be31ff-${build.target}-lgpl-8.1`;
  const url = `https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/${release}/${asset}.tar.xz`;
  const result = downloadCachedReleaseAsset(
    url,
    build.digest,
    undefined,
    process.env.PINNED_RELEASE_CACHE_DIR ??
      join(tmpdir(), 'jovie-pinned-releases')
  );
  if (!result.ok) throw new Error(result.error);
  if (
    createHash('sha256').update(result.bytes).digest('hex') !== build.digest
  ) {
    throw new Error('Chat FFmpeg archive does not match its pinned checksum');
  }

  mkdirSync(cache, { recursive: true });
  const staging = mkdtempSync(join(cache, '.chat-ffmpeg-'));
  try {
    const archive = join(staging, 'ffmpeg.tar.xz');
    writeFileSync(archive, result.bytes);
    execFileSync('tar', [
      '-xJf',
      archive,
      '-C',
      staging,
      `${asset}/bin/ffmpeg`,
      `${asset}/LICENSE.txt`,
    ]);
    rmSync(target, { recursive: true, force: true });
    mkdirSync(target);
    renameSync(join(staging, asset, 'bin/ffmpeg'), join(target, 'ffmpeg'));
    renameSync(
      join(staging, asset, 'LICENSE.txt'),
      join(target, 'LICENSE.txt')
    );
    writeFileSync(
      join(target, 'SOURCE.txt'),
      `${url}\nhttps://github.com/FFmpeg-Builds/FFmpeg-Builds/tree/${release}\n`
    );
    writeFileSync(stamp, '');
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  await stageChatFfmpeg();
}

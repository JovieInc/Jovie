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

// FFmpeg-Builds keeps daily builds for 14 days and month-end builds for two
// years. The Dec 8 daily pin expired and 404ed every cold install, which held
// every production promotion (JOV-7973). Pin a month-end build only.
export const CHAT_FFMPEG_RELEASE = 'autobuild-2026-11-30-12-45';
const version = 'n8.1.3-1018-g945159fc5b';
export const CHAT_FFMPEG_BUILDS = {
  x64: {
    target: 'linux64',
    digest: '254dbd9798cfd2248168239121a3385f06c6d41919051ebe11a5317c2ac2af5e',
  },
  arm64: {
    target: 'linuxarm64',
    digest: '7bb6b61d7b6883f65ad77a674872e2884cbac6de4537bea9d7c99c99642c207c',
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

/**
 * The encoder only converts MOV/AVI chat attachments for playback; the confirm
 * route returns the verified original when it is missing. So an unavailable
 * upstream archive must not fail dependency install or the core web build
 * (JOV-7973): warn loudly and ship without the payload. A checksum mismatch is
 * not unavailability and still fails.
 */
export async function stageChatFfmpeg(
  argv = process.argv,
  {
    platform = process.platform,
    arch = process.arch,
    cache = join(import.meta.dirname, '../node_modules/.cache'),
    runtime = join(import.meta.dirname, '../runtime-data/chat-ffmpeg'),
    download = undefined,
    releaseCache = process.env.PINNED_RELEASE_CACHE_DIR ??
      join(tmpdir(), 'jovie-pinned-releases'),
    warn = message => console.warn(message),
  } = {}
) {
  if (platform !== 'linux') return;
  const build =
    arch === 'x64' || arch === 'arm64' ? CHAT_FFMPEG_BUILDS[arch] : null;
  if (!build) throw new Error(`Unsupported Linux FFmpeg architecture: ${arch}`);

  const target = join(cache, 'jovie-chat-ffmpeg');
  const stamp = join(target, build.digest);
  if (!existsSync(stamp) || !existsSync(join(target, 'ffmpeg'))) {
    const installed = installChatFfmpeg(
      cache,
      target,
      stamp,
      build,
      download,
      releaseCache
    );
    if (!installed.ok) {
      // Never ship a stale payload that no longer matches the pin.
      if (argv.includes('--runtime')) {
        rmSync(runtime, { recursive: true, force: true });
      }
      warn(
        `::warning title=Chat FFmpeg unavailable::${installed.error}. ` +
          'Skipping the MOV/AVI playback encoder; chat attachments keep their ' +
          'verified originals (JOV-7973).'
      );
      return;
    }
  }
  if (!argv.includes('--runtime')) return;
  const binaryDigest = createHash('sha256')
    .update(readFileSync(join(target, 'ffmpeg')))
    .digest('hex');
  writeFileSync(join(target, DIGEST), `${binaryDigest}\n`);
  await compressChatFfmpeg(target, binaryDigest);
  stageRuntimePayload(target, runtime);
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
 * @param {Parameters<typeof downloadCachedReleaseAsset>[2]} download
 * @param {string} releaseCache shared pinned-release archive cache
 * @returns {{ ok: true } | { ok: false, error: string }}
 */
function installChatFfmpeg(
  cache,
  target,
  stamp,
  build,
  download,
  releaseCache
) {
  // This standalone LGPL build uses OpenH264 for AVC and includes its license.
  const asset = `ffmpeg-${version}-${build.target}-lgpl-8.1`;
  const url = `https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/${CHAT_FFMPEG_RELEASE}/${asset}.tar.xz`;
  const result = downloadCachedReleaseAsset(
    url,
    build.digest,
    download,
    releaseCache
  );
  if (!result.ok) {
    return {
      ok: false,
      error: `Chat FFmpeg archive unavailable: ${result.error}`,
    };
  }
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
      `${url}\nhttps://github.com/FFmpeg-Builds/FFmpeg-Builds/tree/${CHAT_FFMPEG_RELEASE}\n`
    );
    writeFileSync(stamp, '');
    return { ok: true };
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

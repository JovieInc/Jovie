import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

function stageChatFfmpeg() {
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
  if (process.argv.includes('--runtime')) {
    cpSync(target, join(import.meta.dirname, '../runtime-data/chat-ffmpeg'), {
      recursive: true,
    });
  }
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

stageChatFfmpeg();

#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// npm's published dist.integrity for this exact release, independently pinned
// outside the mutable cache. Never replace it with a receipt from the cache.
export const PNPM_TOOL_PIN = Object.freeze(
  JSON.parse(
    readFileSync(new URL('./pnpm-tool-pin.json', import.meta.url), 'utf8')
  )
);
const MAX_ARCHIVE_BYTES = 16 * 1024 * 1024;

export function pnpmToolCachePath(root, pin = PNPM_TOOL_PIN) {
  return join(root, 'node_modules/.cache/jovie-ci', `pnpm-${pin.version}.tgz`);
}

function requestedVersionMatches(root, pin) {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  return manifest.packageManager === `pnpm@${pin.version}`;
}

function verifyBytes(bytes, pin) {
  if (bytes.length > MAX_ARCHIVE_BYTES)
    throw new Error('pnpm archive exceeds size bound');
  const actual = `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
  if (actual !== pin.integrity)
    throw new Error('pnpm archive integrity mismatch');
  return bytes;
}

function cacheDirectory(root, create = false) {
  let path = root;
  for (const part of ['node_modules', '.cache', 'jovie-ci']) {
    path = join(path, part);
    let stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat && create) {
      mkdirSync(path);
      stat = lstatSync(path);
    }
    if (!stat) return false;
    if (!stat.isDirectory())
      throw new Error('pnpm cache parent must be an ordinary directory');
  }
  return true;
}

function readVerifiedArchive(root, pin) {
  if (!cacheDirectory(root)) return null;
  const archive = pnpmToolCachePath(root, pin);
  const stat = lstatSync(archive, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile()) throw new Error('pnpm archive must be a regular file');
  if (stat.size > MAX_ARCHIVE_BYTES)
    throw new Error('pnpm archive exceeds size bound');
  return verifyBytes(readFileSync(archive), pin);
}

export function restoreCachedPnpm({ root, runnerTemp, pin = PNPM_TOOL_PIN }) {
  if (!requestedVersionMatches(root, pin)) return null;
  const bytes = readVerifiedArchive(root, pin);
  if (!bytes) return null;
  const scratch = mkdtempSync(join(runnerTemp, 'jovie-pnpm-cache-'));
  try {
    // Extract the verified snapshot, never reread mutable cache bytes after
    // hashing. The complete package includes pnpx and pnpm's bundled workers.
    const archive = join(scratch, 'package.tgz');
    const unpacked = join(scratch, 'package');
    writeFileSync(archive, bytes);
    mkdirSync(unpacked);
    const entries = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' })
      .trim()
      .split('\n');
    if (
      entries.some(
        path => !path.startsWith('package/') || path.split('/').includes('..')
      )
    ) {
      throw new Error('pnpm archive contains an unsafe path');
    }
    execFileSync('tar', [
      '-xzf',
      archive,
      '--strip-components=1',
      '--no-same-owner',
      '-C',
      unpacked,
    ]);
    const manifest = JSON.parse(
      readFileSync(join(unpacked, 'package.json'), 'utf8')
    );
    if (manifest.name !== pin.name || manifest.version !== pin.version) {
      throw new Error('pnpm package does not match the pinned release');
    }
    for (const command of ['pnpm', 'pnpx']) {
      if (!lstatSync(join(unpacked, 'bin', `${command}.cjs`)).isFile()) {
        throw new Error('pnpm archive is missing a pinned executable');
      }
    }
    const dest = join(runnerTemp, 'setup-pnpm');
    const packagePath = join(dest, 'cached-pnpm');
    // Keep the installer's exact PNPM_HOME: changing it also changes pnpm's
    // store path and can force a restored dependency tree to be reinstalled.
    const home = join(dest, 'node_modules/.bin');
    const bin = join(home, 'bin');
    mkdirSync(bin, { recursive: true });
    rmSync(packagePath, { recursive: true, force: true });
    renameSync(unpacked, packagePath);
    for (const command of ['pnpm', 'pnpx']) {
      const executable = join(packagePath, 'bin', `${command}.cjs`);
      chmodSync(executable, 0o755);
      const launcher = join(bin, command);
      rmSync(launcher, { force: true });
      symlinkSync(executable, launcher);
    }
    return { home, bin };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

async function downloadArchive(url) {
  const response = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok || !response.body)
    throw new Error(`pnpm archive download failed: HTTP ${response.status}`);
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > MAX_ARCHIVE_BYTES)
      throw new Error('pnpm archive exceeds size bound');
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export async function preparePnpmToolCache({
  root,
  pin = PNPM_TOOL_PIN,
  download = downloadArchive,
}) {
  if (!requestedVersionMatches(root, pin)) return false;
  try {
    if (readVerifiedArchive(root, pin)) return true;
  } catch {
    // Replace a rejected cache entry with independently verified npm bytes.
  }
  const bytes = verifyBytes(await download(pin.tarball), pin);
  cacheDirectory(root, true);
  const archive = pnpmToolCachePath(root, pin);
  const scratch = mkdtempSync(join(dirname(archive), 'pnpm-download-'));
  try {
    const temporary = join(scratch, 'package.tgz');
    writeFileSync(temporary, bytes);
    renameSync(temporary, archive);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  return true;
}

function output(name, value) {
  const line = `${name}=${value}\n`;
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, line);
  else process.stdout.write(line);
}

async function main(command) {
  if (!['restore', 'prepare'].includes(command))
    throw new Error('expected restore or prepare');
  const root = process.env.GITHUB_WORKSPACE || process.cwd();
  try {
    if (command === 'prepare') {
      output('ready', await preparePnpmToolCache({ root }));
      return;
    }
    if (!process.env.RUNNER_TEMP) throw new Error('RUNNER_TEMP is required');
    const restored = restoreCachedPnpm({
      root,
      runnerTemp: process.env.RUNNER_TEMP,
    });
    if (restored) {
      if (!process.env.GITHUB_PATH || !process.env.GITHUB_ENV)
        throw new Error('GitHub environment files are required');
      appendFileSync(process.env.GITHUB_PATH, `${restored.bin}\n`);
      appendFileSync(process.env.GITHUB_ENV, `PNPM_HOME=${restored.home}\n`);
    }
    output('restored', Boolean(restored));
  } catch (error) {
    // Cache failure is not permission to execute it. The caller retains its
    // pinned installer and withholds a new cache save when seeding fails.
    console.log(`::notice::Pinned pnpm cache unavailable: ${error.message}`);
    output(command === 'restore' ? 'restored' : 'ready', false);
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main(process.argv[2]).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

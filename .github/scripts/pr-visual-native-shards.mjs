import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { nativeVisualSurfaces } from './pr-visual-native-surfaces.mjs';

// A Mac spends about 13 minutes building and 20 seconds on a picture, so this
// many leave it a wide margin inside the job's 35 minutes.
const SCREENS_PER_MAC = 40;

/**
 * Splits the screens over as few Macs as finish in time. Screens of one test
 * stay together, and so does everything from the Mac app, so no test runs and
 * no Mac app is built twice.
 * @param {readonly string[]} screens
 * @returns {string[][]}
 */
export function nativeShards(screens, perMac = SCREENS_PER_MAC) {
  /** @type {Map<string, string[]>} */
  const groups = new Map();
  for (const screen of screens) {
    const surface = nativeVisualSurfaces[screen];
    const key = surface?.platform === 'macos' ? 'macos' : surface?.test;
    if (!key) throw new Error(`Unknown native screen ${screen}`);
    groups.set(key, [...(groups.get(key) ?? []), screen]);
  }
  const count = Math.min(groups.size, Math.ceil(screens.length / perMac));
  const shards = Array.from(
    { length: count },
    () => /** @type {string[]} */ ([])
  );
  for (const group of [...groups.values()].sort(
    (a, b) => b.length - a.length
  )) {
    shards.reduce((a, b) => (b.length < a.length ? b : a)).push(...group);
  }
  return shards;
}

/** Joins every Mac's pictures into the one folder the evidence gate reads. */
export function mergeNativeCaptures(from, to) {
  const nativeCaptures = [];
  const sources = new Set();
  const seen = new Set();
  mkdirSync(to, { recursive: true });
  for (const part of readdirSync(from).sort()) {
    const manifest = JSON.parse(
      readFileSync(join(from, part, 'manifest.json'), 'utf8')
    );
    sources.add(manifest.sourceSha);
    for (const row of manifest.nativeCaptures) {
      if (
        !Object.hasOwn(nativeVisualSurfaces, row.screen) ||
        seen.has(row.screen)
      )
        throw new Error(`Unexpected native picture ${row.screen}`);
      seen.add(row.screen);
      const file = `${row.screen}.png`;
      copyFileSync(join(from, part, file), join(to, file));
      nativeCaptures.push(row);
    }
  }
  if (sources.size !== 1)
    throw new Error('Native pictures must all come from one commit');
  const [sourceSha] = sources;
  writeFileSync(
    join(to, 'manifest.json'),
    JSON.stringify({ sourceSha, nativeCaptures }, null, 2)
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [from, to] = process.argv.slice(2);
  mergeNativeCaptures(from, to);
}

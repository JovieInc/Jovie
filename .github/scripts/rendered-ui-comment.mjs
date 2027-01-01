#!/usr/bin/env node
// Builds the PR comment that shows a UI PR's rendered phone and desktop
// captures inline, from the evidence that PR Visual Review already uploads:
// web route captures and native iPhone and Mac screens.
//
// Trust: the evidence came from PR-controlled code. `take` copies only flat
// manifest.json and capture PNG files out of the downloaded evidence, under
// strict name, size and signature checks; `build` reads only those copies.
// Neither runs anything from the evidence. Every value that reaches the comment is re-derived from a
// strict pattern, so the evidence cannot inject markdown, links or mentions.
//
//   node .github/scripts/rendered-ui-comment.mjs take --from <download> --dir <kept>
//   node .github/scripts/rendered-ui-comment.mjs take-native --from <download> --dir <kept>
//   node .github/scripts/rendered-ui-comment.mjs build --dir <kept> \
//     --repo owner/name --pr <n> --sha <40-hex> --branch <image branch> \
//     --run-url <https://github.com/...> --out-body comment.md \
//     --out-files files.txt

import {
  closeSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const COMMENT_MARKER = '<!-- jovie-pr-visual-comment/v1 -->';
export const MAX_ROUTES = 8;
export const MAX_MANIFEST_BYTES = 2 * 1024 * 1024;
export const CAPTURE_FILE =
  /^([a-z0-9]+(?:-[a-z0-9]+)*)-(desktop|mobile)\.png$/;
// Native screens are named for their surface id (ios-library-photos.png).
export const NATIVE_FILE = /^((?:ios|mac)-[a-z0-9]+(?:-[a-z0-9]+)*)\.png$/;
export const NATIVE_MANIFEST = 'native-manifest.json';
export const MAX_NATIVE = 8;
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_KEPT_IMAGES = 120;
const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

function startsWithPng(path) {
  const fd = openSync(path, 'r');
  try {
    const head = Buffer.alloc(PNG_SIGNATURE.length);
    const read = readSync(fd, head, 0, head.length, 0);
    return read === head.length && head.equals(PNG_SIGNATURE);
  } finally {
    closeSync(fd);
  }
}

function takeFlat({ from, dir, image, manifestAs }) {
  mkdirSync(dir, { recursive: true });
  const kept = [];
  let images = 0;
  for (const name of readdirSync(from).sort()) {
    const isManifest = name === 'manifest.json';
    if (!isManifest && !image.test(name)) continue;
    // The manifest names the images, so the cap never counts or drops it.
    if (!isManifest && images >= MAX_KEPT_IMAGES) continue;
    const path = join(from, name);
    const info = lstatSync(path);
    if (!info.isFile()) continue;
    if (info.size > (isManifest ? MAX_MANIFEST_BYTES : MAX_IMAGE_BYTES))
      continue;
    if (!isManifest && !startsWithPng(path)) continue;
    const target = isManifest ? manifestAs : name;
    copyFileSync(path, join(dir, target));
    kept.push(target);
    if (!isManifest) images += 1;
  }
  return kept;
}

// Copies only top-level manifest.json and capture PNGs from `from` to `dir`.
// Links, folders, oversized files and PNGs without a PNG signature are skipped.
export function takeCaptures({ from, dir }) {
  return takeFlat({
    from,
    dir,
    image: CAPTURE_FILE,
    manifestAs: 'manifest.json',
  });
}

// Same checks for the native capture evidence (pr-visual-ios-<sha>). Its
// manifest is kept as native-manifest.json so it never replaces the web one.
export function takeNativeCaptures({ from, dir }) {
  return takeFlat({
    from,
    dir,
    image: NATIVE_FILE,
    manifestAs: NATIVE_MANIFEST,
  });
}
const SHA = /^[0-9a-f]{40}$/;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const BRANCH = /^pr-visual-[1-9][0-9]*$/;
const RUN_URL =
  /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/actions\/runs\/[1-9][0-9]*$/;
const ROUTE = /^\/[A-Za-z0-9/_.-]{0,79}$/;
const DEVICE = /^(?:Mac|iPhone(?: [A-Za-z0-9()]{1,12}){0,4})$/;

/**
 * Picks the captures to show from an untrusted manifest. Only files that
 * match the capture naming scheme and exist on disk are kept. Routes keep the
 * manifest's order; a route shows when it has at least one capture.
 * @param {unknown} manifest
 * @param {(file: string) => boolean} fileExists
 */
export function selectCaptures(manifest, fileExists) {
  const captures = Array.isArray(manifest?.captures) ? manifest.captures : [];
  /** @type {Map<string, {stem: string, route: string, mobile?: string, desktop?: string}>} */
  const byStem = new Map();
  for (const capture of captures) {
    const file = typeof capture?.path === 'string' ? capture.path : '';
    const match = CAPTURE_FILE.exec(file);
    if (!match || !fileExists(file)) continue;
    const [, stem, viewport] = match;
    const route =
      typeof capture.route === 'string' && ROUTE.test(capture.route)
        ? capture.route
        : `/${stem}`;
    const entry = byStem.get(stem) ?? { stem, route };
    if (!entry[viewport]) entry[viewport] = file;
    byStem.set(stem, entry);
  }
  const all = [...byStem.values()];
  return {
    shown: all.slice(0, MAX_ROUTES),
    hidden: Math.max(0, all.length - MAX_ROUTES),
  };
}

/**
 * Picks native screens from an untrusted native manifest. A screen shows only
 * when its file is `<screen>.png`, matches the native naming scheme and exists
 * on disk. The device name is kept only when it reads as an iPhone or Mac.
 * @param {unknown} manifest
 * @param {(file: string) => boolean} fileExists
 */
export function selectNativeCaptures(manifest, fileExists) {
  const captures = Array.isArray(manifest?.nativeCaptures)
    ? manifest.nativeCaptures
    : [];
  /** @type {Map<string, {screen: string, device: string, file: string}>} */
  const byScreen = new Map();
  for (const capture of captures) {
    const file =
      typeof capture?.screenshot === 'string' ? capture.screenshot : '';
    const match = NATIVE_FILE.exec(file);
    if (!match || capture.screen !== match[1] || !fileExists(file)) continue;
    if (byScreen.has(match[1])) continue;
    const isMac = match[1].startsWith('mac-');
    const device =
      typeof capture.device === 'string' && DEVICE.test(capture.device)
        ? capture.device
        : isMac
          ? 'Mac'
          : 'iPhone';
    byScreen.set(match[1], { screen: match[1], device, file });
  }
  const all = [...byScreen.values()];
  return {
    native: all.slice(0, MAX_NATIVE),
    nativeRest: all.slice(MAX_NATIVE),
  };
}

/**
 * @param {{repo: string, pr: number, sha: string, branch: string, runUrl: string,
 *   shown: Array<{route: string, mobile?: string, desktop?: string}>, hidden: number,
 *   native?: Array<{screen: string, device: string, file: string}>, nativeRest?: Array<{screen: string, file: string}>}} input
 */
export function buildCommentBody({
  repo,
  pr,
  sha,
  branch,
  runUrl,
  shown,
  hidden,
  native = [],
  nativeRest = [],
}) {
  if (!REPO.test(repo)) throw new Error('repo must be owner/name');
  if (!Number.isInteger(pr) || pr < 1)
    throw new Error('pr must be a PR number');
  if (!SHA.test(sha)) throw new Error('sha must be a 40-hex commit');
  if (!BRANCH.test(branch)) throw new Error('branch must be pr-visual-<n>');
  if (!RUN_URL.test(runUrl))
    throw new Error('run url must be a GitHub Actions run');
  const image = (file, width, alt) =>
    `<img src="https://github.com/${repo}/raw/${branch}/${sha}/${file}" width="${width}" alt="${alt}">`;
  const lines = [
    COMMENT_MARKER,
    `**Rendered UI** for \`${sha.slice(0, 7)}\`: phone and desktop.`,
    '',
  ];
  for (const { route, mobile, desktop } of shown) {
    lines.push(`\`${route}\``, '');
    const row = [];
    if (mobile) row.push(image(mobile, 240, `${route} on phone`));
    if (desktop) row.push(image(desktop, 600, `${route} on desktop`));
    lines.push(row.join(' '), '');
  }
  for (const { screen, device, file } of native) {
    const width = screen.startsWith('mac-') ? 600 : 240;
    lines.push(`\`${screen}\` on ${device}`, '');
    lines.push(image(file, width, `${screen} on ${device}`), '');
  }
  if (nativeRest.length > 0) {
    lines.push(
      `Also: ${nativeRest
        .map(
          ({ screen, file }) =>
            `[${screen}](https://github.com/${repo}/raw/${branch}/${sha}/${file})`
        )
        .join(', ')}.`,
      ''
    );
  }
  if (hidden > 0) {
    lines.push(
      `${hidden} more screen${hidden === 1 ? '' : 's'} in the [capture run](${runUrl}).`,
      ''
    );
  } else {
    lines.push(
      `From the [capture run](${runUrl}). This comment updates on every push.`,
      ''
    );
  }
  return lines.join('\n');
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i];
    if (!key?.startsWith('--') || argv[i + 1] === undefined) {
      throw new Error(`Expected --flag value pairs, got ${key}`);
    }
    out[key.slice(2)] = argv[i + 1];
  }
  return out;
}

function readManifest(dir, name) {
  const path = join(dir, name);
  if (!existsSync(path)) return null;
  if (statSync(path).size > MAX_MANIFEST_BYTES) {
    throw new Error(`${name} is larger than the 2 MiB cap`);
  }
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function runBuild(args) {
  const dir = args.dir;
  const exists = file => existsSync(join(dir, file));
  const { shown, hidden } = selectCaptures(
    readManifest(dir, 'manifest.json'),
    exists
  );
  const { native, nativeRest } = selectNativeCaptures(
    readManifest(dir, NATIVE_MANIFEST),
    exists
  );
  if (shown.length === 0 && native.length === 0) {
    return { shown, hidden, native, nativeRest };
  }
  const body = buildCommentBody({
    repo: args.repo,
    pr: Number(args.pr),
    sha: args.sha,
    branch: args.branch,
    runUrl: args['run-url'],
    shown,
    hidden,
    native,
    nativeRest,
  });
  writeFileSync(args['out-body'], body);
  const files = [
    ...shown.flatMap(({ mobile, desktop }) =>
      [mobile, desktop].filter(Boolean)
    ),
    ...[...native, ...nativeRest].map(({ file }) => file),
  ];
  writeFileSync(args['out-files'], `${files.join('\n')}\n`);
  return { shown, hidden, native, nativeRest };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [command, ...rest] = process.argv.slice(2);
  if (command === 'take') {
    const kept = takeCaptures(parseArgs(rest));
    console.log(`kept ${kept.length} files`);
  } else if (command === 'take-native') {
    const kept = takeNativeCaptures(parseArgs(rest));
    console.log(`kept ${kept.length} native files`);
  } else if (command === 'build') {
    const { shown, hidden, native, nativeRest } = runBuild(parseArgs(rest));
    console.log(
      `routes shown=${shown.length} hidden=${hidden} native shown=${native.length} linked=${nativeRest.length}`
    );
  } else {
    console.error(
      'usage: rendered-ui-comment.mjs take|take-native|build ... (see header)'
    );
    process.exit(2);
  }
}

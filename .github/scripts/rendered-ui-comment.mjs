#!/usr/bin/env node
// Builds the PR comment that shows a UI PR's rendered phone and desktop
// captures inline, from the evidence that PR Visual Review already uploads.
//
// Trust: the evidence came from PR-controlled code. `take` copies only flat
// manifest.json and capture PNG files out of the downloaded evidence, under
// strict name, size and signature checks; `build` reads only those copies.
// Neither runs anything from the evidence. Every value that reaches the comment is re-derived from a
// strict pattern, so the evidence cannot inject markdown, links or mentions.
//
//   node .github/scripts/rendered-ui-comment.mjs take --from <download> --dir <kept>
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
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_KEPT_FILES = 40;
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

// Copies only top-level manifest.json and capture PNGs from `from` to `dir`.
// Links, folders, oversized files and PNGs without a PNG signature are skipped.
export function takeCaptures({ from, dir }) {
  mkdirSync(dir, { recursive: true });
  const kept = [];
  for (const name of readdirSync(from).sort()) {
    if (kept.length >= MAX_KEPT_FILES) break;
    const isManifest = name === 'manifest.json';
    if (!isManifest && !CAPTURE_FILE.test(name)) continue;
    const path = join(from, name);
    const info = lstatSync(path);
    if (!info.isFile()) continue;
    if (info.size > (isManifest ? MAX_MANIFEST_BYTES : MAX_IMAGE_BYTES))
      continue;
    if (!isManifest && !startsWithPng(path)) continue;
    copyFileSync(path, join(dir, name));
    kept.push(name);
  }
  return kept;
}
const SHA = /^[0-9a-f]{40}$/;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const BRANCH = /^pr-visual-[1-9][0-9]*$/;
const RUN_URL =
  /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/actions\/runs\/[1-9][0-9]*$/;
const ROUTE = /^\/[A-Za-z0-9/_.-]{0,79}$/;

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
 * @param {{repo: string, pr: number, sha: string, branch: string, runUrl: string,
 *   shown: Array<{route: string, mobile?: string, desktop?: string}>, hidden: number}} input
 */
export function buildCommentBody({
  repo,
  pr,
  sha,
  branch,
  runUrl,
  shown,
  hidden,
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
  if (hidden > 0) {
    lines.push(
      `${hidden} more route${hidden === 1 ? '' : 's'} in the [capture run](${runUrl}).`,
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

export function runBuild(args) {
  const dir = args.dir;
  const manifestPath = join(dir, 'manifest.json');
  if (!existsSync(manifestPath)) return { shown: [], hidden: 0 };
  if (statSync(manifestPath).size > MAX_MANIFEST_BYTES) {
    throw new Error('manifest.json is larger than the 2 MiB cap');
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const { shown, hidden } = selectCaptures(manifest, file =>
    existsSync(join(dir, file))
  );
  if (shown.length === 0) return { shown, hidden };
  const body = buildCommentBody({
    repo: args.repo,
    pr: Number(args.pr),
    sha: args.sha,
    branch: args.branch,
    runUrl: args['run-url'],
    shown,
    hidden,
  });
  writeFileSync(args['out-body'], body);
  const files = shown.flatMap(({ mobile, desktop }) =>
    [mobile, desktop].filter(Boolean)
  );
  writeFileSync(args['out-files'], `${files.join('\n')}\n`);
  return { shown, hidden };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [command, ...rest] = process.argv.slice(2);
  if (command === 'take') {
    const kept = takeCaptures(parseArgs(rest));
    console.log(`kept ${kept.length} files`);
  } else if (command === 'build') {
    const { shown, hidden } = runBuild(parseArgs(rest));
    console.log(`routes shown=${shown.length} hidden=${hidden}`);
  } else {
    console.error('usage: rendered-ui-comment.mjs take|build ... (see header)');
    process.exit(2);
  }
}

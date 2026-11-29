/**
 * MKT-D20: no artist-face album art on marketing pages.
 *
 * Tim (2026-11-29): "album art with the artists face should be avoided on
 * marketing pages because it makes them look to similar to artist pages."
 *
 * Every artwork or photo a marketing page loads must be in
 * marketing-artwork.json, looked at and marked `face: true | false`. This
 * check walks the marketing source roots and the data, content and homepage
 * feature modules they import, resolves every raster path literal they name
 * (including `${CONST}/file.webp` templates over a local string constant),
 * and fails when one is:
 *   - `face-led:<asset> <- <file>`  marked face: true, with no founder exception;
 *   - `unlisted:<asset> <- <file>`  a public image the manifest does not list;
 *   - `unclassified:<asset>`        listed without a true/false face value.
 * Paths under `notArtwork` (logos, OG cards, product captures) are skipped.
 * A scan that finds no artwork at all fails too, so a broken walk never
 * passes quietly. No baseline: any id fails.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MARKETING_SOURCE_ROOTS, REPO_ROOT, walkFiles } from './paths.mjs';

export const ARTWORK_MANIFEST =
  'scripts/invariants/art-direction/marketing-artwork.json';

const WEB = 'apps/web';
const PUBLIC = 'apps/web/public';

/** Imported modules outside the marketing roots that still feed its art. */
export const FOLLOW_ROOTS = Object.freeze([
  ...MARKETING_SOURCE_ROOTS,
  'apps/web/data',
  'apps/web/content',
  'apps/web/components/features/home',
]);

const ALIASES = [
  ['@/atoms/', 'components/atoms/'],
  ['@/molecules/', 'components/molecules/'],
  ['@/organisms/', 'components/organisms/'],
  ['@/features/', 'components/features/'],
  ['@/app/', 'app/'],
  ['@/', ''],
];
const EXTENSIONS = ['', '.ts', '.tsx', '.js', '.mjs', '.json'];
const INDEXES = ['/index.ts', '/index.tsx', '/index.js'];
const SKIP_FILE = /\.(?:test|spec|stories)\.[cm]?[jt]sx?$/u;
const IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"\n]+)['"]/gu;
const STRING_CONST =
  /\bconst\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=\s*(['"`])([^'"`$\n]*)\2/gu;
const RASTER_TOKEN = /[\w\-./${}]*\.(?:png|jpe?g|webp|avif|gif)\b/giu;
const TEMPLATE_REF = /\$\{\s*([A-Za-z_$][\w$]*)\s*\}/gu;

const toPosix = path => path.split('\\').join('/');
const underAny = (rel, entries) =>
  entries.some(entry =>
    entry.path.endsWith('/') ? rel.startsWith(entry.path) : rel === entry.path
  );

/** Block and line comments out, string contents kept. */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//gu, block => block.replace(/[^\n]/gu, ' '))
    .replace(/(^|[\s;{}()])\/\/.*$/gmu, '$1');
}

function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function resolveImport(repoRoot, fromRel, spec) {
  let base;
  if (spec.startsWith('.')) {
    base = join(repoRoot, dirname(fromRel), spec);
  } else {
    const alias = ALIASES.find(([prefix]) => spec.startsWith(prefix));
    if (!alias) return null;
    base = join(repoRoot, WEB, alias[1] + spec.slice(alias[0].length));
  }
  for (const candidate of [
    ...EXTENSIONS.map(ext => base + ext),
    ...INDEXES.map(ext => base + ext),
  ]) {
    if (isFile(candidate)) return toPosix(relative(repoRoot, candidate));
  }
  return null;
}

/** The literal public path a raster token names, or null when it names none. */
export function resolveAssetToken(token, constants) {
  let value = token.replace(TEMPLATE_REF, (whole, name) =>
    constants.has(name) ? constants.get(name) : whole
  );
  if (value.includes('${')) value = value.slice(value.lastIndexOf('}') + 1);
  if (value.startsWith(`${PUBLIC}/`)) return value;
  if (value.startsWith('/') && !value.startsWith('//')) return PUBLIC + value;
  return null;
}

/** Asset references and imports named by one source text. */
export function scanSource(path, text) {
  const source = path.endsWith('.json') ? text : stripComments(text);
  const constants = new Map();
  for (const match of source.matchAll(STRING_CONST)) {
    constants.set(match[1], match[3]);
  }
  const assets = new Set();
  for (const match of source.matchAll(RASTER_TOKEN)) {
    const asset = resolveAssetToken(match[0], constants);
    if (asset) assets.add(asset);
  }
  const imports = [...source.matchAll(IMPORT)].map(match => match[1]);
  return { assets: [...assets], imports };
}

export function validateManifest(manifest, exists) {
  const errors = [];
  if (manifest?.schema !== 'jovie.marketing-artwork/v1') {
    return ['manifest: schema must be jovie.marketing-artwork/v1'];
  }
  for (const key of ['notArtwork', 'notMarketingSources']) {
    for (const entry of manifest[key] ?? []) {
      if (!entry.path || !String(entry.reason ?? '').trim())
        errors.push(`manifest: ${key} entry needs path and reason`);
    }
  }
  const seen = new Set();
  for (const asset of manifest.assets ?? []) {
    const at = asset.path ?? '(no path)';
    if (seen.has(at)) errors.push(`duplicate:${at}`);
    seen.add(at);
    if (typeof asset.face !== 'boolean') errors.push(`unclassified:${at}`);
    if (!String(asset.subject ?? '').trim())
      errors.push(`manifest: ${at} needs a subject (what the image shows)`);
    if (!exists(at)) errors.push(`missing-file:${at}`);
    if (asset.exception !== undefined) {
      const { reason, approvedBy, at: when } = asset.exception ?? {};
      if (
        !String(reason ?? '').trim() ||
        !String(approvedBy ?? '').trim() ||
        Number.isNaN(Date.parse(when ?? ''))
      )
        errors.push(
          `manifest: ${at} exception needs reason, approvedBy and a valid at`
        );
    }
  }
  return errors;
}

/**
 * @param {string} repoRoot
 * @param {{ sources?: Map<string, string> }} [options] source text overrides
 *   by repo-relative path (tests seed a break without touching the tree).
 */
export function scanMarketingArtwork(repoRoot = REPO_ROOT, options = {}) {
  const overrides = options.sources ?? new Map();
  const manifestPath = join(repoRoot, ARTWORK_MANIFEST);
  if (!existsSync(manifestPath)) {
    return { failures: [`manifest missing: ${ARTWORK_MANIFEST}`], refs: [] };
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const failures = validateManifest(manifest, rel =>
    existsSync(join(repoRoot, rel))
  );
  if (failures[0]?.startsWith('manifest: schema'))
    return { failures, refs: [] };

  const notArtwork = manifest.notArtwork ?? [];
  const skipSources = manifest.notMarketingSources ?? [];
  const byPath = new Map((manifest.assets ?? []).map(a => [a.path, a]));
  const inFollowRoot = rel =>
    FOLLOW_ROOTS.some(root => rel === root || rel.startsWith(`${root}/`)) &&
    !SKIP_FILE.test(rel) &&
    !underAny(rel, skipSources);

  const queue = walkFiles(repoRoot, MARKETING_SOURCE_ROOTS)
    .map(file => toPosix(relative(repoRoot, file)))
    .filter(inFollowRoot);
  const visited = new Set();
  const refs = [];
  while (queue.length > 0) {
    const rel = queue.pop();
    if (visited.has(rel)) continue;
    visited.add(rel);
    const text =
      overrides.get(rel) ?? readFileSync(join(repoRoot, rel), 'utf8');
    const { assets, imports } = scanSource(rel, text);
    for (const asset of assets) {
      if (existsSync(join(repoRoot, asset))) refs.push({ asset, file: rel });
    }
    for (const spec of imports) {
      const target = resolveImport(repoRoot, rel, spec);
      if (target && !visited.has(target) && inFollowRoot(target))
        queue.push(target);
    }
  }

  const artwork = refs.filter(ref => !underAny(ref.asset, notArtwork));
  if (artwork.length === 0) {
    failures.push(
      'scan found no marketing artwork references; the walk is broken, not clean'
    );
  }
  for (const { asset, file } of artwork) {
    const entry = byPath.get(asset);
    if (!entry) failures.push(`unlisted:${asset} <- ${file}`);
    else if (entry.face === true && !entry.exception)
      failures.push(`face-led:${asset} <- ${file}`);
  }
  return { failures: [...new Set(failures)].sort(), refs: artwork };
}

export async function check(repoRoot = REPO_ROOT) {
  const { failures } = scanMarketingArtwork(repoRoot);
  return { failures, ids: failures };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { failures, refs } = scanMarketingArtwork();
  if (failures.length > 0) {
    process.stderr.write(
      `no-face-art (MKT-D20): ${failures.length} failure(s)\n${failures.join('\n')}\n`
    );
    process.exitCode = 1;
  } else {
    process.stdout.write(
      `no-face-art (MKT-D20): ok, ${refs.length} artwork reference(s), none face-led\n`
    );
  }
}

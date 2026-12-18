// The component certification registry has no hand-kept file.
//
// Each certified component declares its own gates and waivers in a sibling
// `<Component>.cert.json` (`Button.tsx` -> `Button.cert.json`):
//
//   { "gates": ["ds-owner", "tokens"], "waivers": { "offline": "It never fetches." } }
//
// A `directory.cert.json` gates every component under its directory (the
// prefix key `dir/`). The registry is derived by walking `apps/` and
// `packages/` at use time, so PRs that certify different components never
// edit the same file. Policy lives in code (DEFAULT_POLICY in
// component-certificate.mjs).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const CERT_DECLARATION_SUFFIX = '.cert.json';
const DIRECTORY_DECLARATION = `directory${CERT_DECLARATION_SUFFIX}`;
const DECLARATION_ROOTS = Object.freeze(['apps', 'packages']);
const KEYS = Object.freeze(['gates', 'waivers']);
const SKIPPED_DIRS = new Set(['node_modules']);
// The retired central registry. Nothing reads it any more, so a branch that
// still writes it (cut before the move) must fail rather than be ignored.
const LEGACY_REGISTRY = 'docs/design-system/component-certification.json';
const LEGACY_SHARDS = 'docs/design-system/component-certification.d';

/** @param {string} a @param {string} b */
const comparePaths = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
/** @param {Record<string, any>} [map] */
const sortByPath = (map = {}) =>
  Object.fromEntries(
    Object.entries(map).sort(([a], [b]) => comparePaths(a, b))
  );

/**
 * Where a component's declaration lives: `X.tsx` -> `X.cert.json`, and a
 * directory prefix `dir/` -> `dir/directory.cert.json`.
 * @param {string} component repo-relative `.tsx` path or `dir/` prefix
 */
export function declarationPathFor(component) {
  if (component.endsWith('/')) return `${component}${DIRECTORY_DECLARATION}`;
  if (!component.endsWith('.tsx'))
    throw new Error(`${component}: not a .tsx component or a dir/ prefix`);
  return `${component.slice(0, -'.tsx'.length)}${CERT_DECLARATION_SUFFIX}`;
}

/** @param {string} declaration repo-relative declaration path */
function componentForDeclaration(declaration) {
  if (declaration.endsWith(`/${DIRECTORY_DECLARATION}`))
    return declaration.slice(0, -DIRECTORY_DECLARATION.length);
  return `${declaration.slice(0, -CERT_DECLARATION_SUFFIX.length)}.tsx`;
}

/** Repo-relative declaration paths under apps/ and packages/, sorted. */
function findCertificationDeclarations(root) {
  /** @type {string[]} */
  const found = [];
  const walk = (/** @type {string} */ dir) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || SKIPPED_DIRS.has(entry.name))
          continue;
        walk(join(dir, entry.name));
      } else if (entry.name.endsWith(CERT_DECLARATION_SUFFIX)) {
        found.push(relative(root, join(dir, entry.name)).split(sep).join('/'));
      }
    }
  };
  for (const top of DECLARATION_ROOTS) walk(join(root, top));
  return found.sort(comparePaths);
}

/** @param {string} path @param {unknown} doc @returns {string[]} */
function declarationErrors(path, doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc))
    return [`${path}: must be an object with gates and/or waivers`];
  const errors = [];
  for (const key of Object.keys(doc))
    if (!KEYS.includes(/** @type {any} */ (key)))
      errors.push(`${path}: unknown key ${key}`);
  const { gates, waivers } = /** @type {Record<string, any>} */ (doc);
  if (gates === undefined && waivers === undefined)
    errors.push(`${path}: declares neither gates nor waivers`);
  if (gates !== undefined && !Array.isArray(gates))
    errors.push(`${path}: gates must be a list of criteria`);
  if (waivers !== undefined) {
    if (!waivers || typeof waivers !== 'object' || Array.isArray(waivers))
      errors.push(`${path}: waivers must map a state to a written reason`);
    else
      for (const [state, reason] of Object.entries(waivers))
        if (typeof reason !== 'string' || !reason.trim())
          errors.push(`${path}: waiver ${state} needs a written reason`);
  }
  return errors;
}

/** @param {string} root @returns {string[]} */
function legacyRegistryErrors(root) {
  let shards = [];
  try {
    shards = readdirSync(join(root, LEGACY_SHARDS)).filter(name =>
      name.endsWith('.json')
    );
  } catch {}
  return [
    ...(existsSync(join(root, LEGACY_REGISTRY)) ? [LEGACY_REGISTRY] : []),
    ...shards.map(name => `${LEGACY_SHARDS}/${name}`),
  ].map(
    path =>
      `${path}: the central registry is retired and no longer read; move its gates and waivers into each component's sibling <Component>.cert.json`
  );
}

/**
 * The registry derived from every declaration, the errors the gate reports
 * (bad JSON or shape, a declaration whose component does not exist, or a
 * leftover file of the retired central registry), and `owner`: which declaration names each gate and waiver key.
 *
 * `only` limits the read to those components' own declarations without
 * walking the tree, for a scoped `--component` run (directory gates are not
 * read then; only --gate and --all apply gates).
 * @param {string} root repo root
 * @param {{ only?: string[] }} [options]
 */
export function readCertificationRegistry(root, { only } = {}) {
  /** @type {string[]} */
  const errors = [];
  /** @type {Record<string, Record<string, string>>} */
  const owner = { gates: {}, waivers: {} };
  /** @type {{ gates: Record<string, any>, waivers: Record<string, any> }} */
  const registry = { gates: {}, waivers: {} };
  const declarations = only
    ? only
        .filter(component => component.endsWith('.tsx'))
        .map(declarationPathFor)
        .filter(path => existsSync(join(root, path)))
    : findCertificationDeclarations(root);
  if (!only) errors.push(...legacyRegistryErrors(root));
  for (const path of declarations) {
    let doc;
    try {
      doc = JSON.parse(readFileSync(join(root, path), 'utf8'));
    } catch (error) {
      errors.push(
        `${path}: invalid JSON (${/** @type {Error} */ (error).message})`
      );
      continue;
    }
    const problems = declarationErrors(path, doc);
    if (problems.length) {
      errors.push(...problems);
      continue;
    }
    const component = componentForDeclaration(path);
    // A gate on a missing file still reaches the gate, which reports
    // "matches no component"; a waiver alone would be silently dead.
    if (
      !component.endsWith('/') &&
      doc.gates === undefined &&
      !existsSync(join(root, component))
    )
      errors.push(`${path}: waives ${component}, which does not exist`);
    for (const key of KEYS) {
      if (doc[key] === undefined) continue;
      owner[key][component] = path;
      registry[key][component] = doc[key];
    }
  }
  registry.gates = sortByPath(registry.gates);
  registry.waivers = sortByPath(registry.waivers);
  return { registry, errors, owner };
}

/** JSON as Biome formats it: a list of strings that fits stays on one line. */
function formatDeclaration(doc) {
  return `${JSON.stringify(doc, null, 2).replace(
    /\[\n((?: {4}"[^"\n]*",?\n)+) {2}\]/g,
    (whole, body) => {
      const items = body
        .trim()
        .split('\n')
        .map((/** @type {string} */ line) => line.trim().replace(/,$/, ''));
      const line = `[${items.join(', ')}]`;
      return line.length + 11 <= 80 ? line : whole;
    }
  )}\n`;
}

/**
 * Merge into a component's own declaration: `gates` replaces the list,
 * `waivers` adds reasons for states it does not waive yet.
 * @param {string} root
 * @param {string} component
 * @param {{ gates?: string[], waivers?: Record<string, string> }} change
 * @param {{ write?: boolean }} [options]
 * @returns {{ path: string, text: string, changed: boolean }}
 */
export function mergeCertificationDeclaration(
  root,
  component,
  change,
  { write = true } = {}
) {
  const path = declarationPathFor(component);
  const file = join(root, path);
  const before = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const doc = before ? JSON.parse(before) : {};
  if (change.gates) doc.gates = change.gates;
  if (change.waivers) {
    const waivers = { ...(doc.waivers ?? {}) };
    for (const [state, reason] of Object.entries(change.waivers))
      if (!waivers[state]) waivers[state] = reason;
    if (Object.keys(waivers).length) doc.waivers = waivers;
  }
  const ordered = Object.fromEntries(
    KEYS.filter(key => doc[key] !== undefined).map(key => [key, doc[key]])
  );
  const text = formatDeclaration(ordered);
  const changed = text !== before;
  if (changed && write) writeFileSync(file, text);
  return { path, text, changed };
}

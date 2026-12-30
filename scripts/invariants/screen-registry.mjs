// @queue-drift-baseline {"baseline":"scripts/invariants/screen-design.baseline.json","semantic":"shrink-only","id":"screen-design","check":"pnpm screen-registration-gate","tighten":"pnpm screen-registration-gate --tighten"}
// Screen registrations, consumed by the screen certification gate.
//
// There is no hand-kept list. Each screen declares itself in a
// `<screen id>.screen.json` file next to the source it describes (the
// directory of its first source), so a PR that adds or changes a screen never
// edits a shared file. The registry is derived here, at import time, by
// walking `apps/` for those declarations.
//
// A declaration holds { id, platform, owner, sources, viewports } and, for an
// out-of-scope screen, { excluded: true, reason }. Sources stay repo-relative.
// When two gated screens claim the same source, the gate classifies a change
// to it by the first screen in registry order, so one of the two must say
// `"yieldsTo": "<other id>"`; an unresolved overlap is a registry issue.
//
// Order: gated screens before excluded ones, then by platform (web,
// macos-electron, ios), then by id, with each yielding screen moved to just
// after the screen it yields to.
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCREEN_DECLARATION_SUFFIX = '.screen.json';
const SCREEN_DECLARATION_ROOT = 'apps';
const PLATFORM_ORDER = Object.freeze(['web', 'macos-electron', 'ios']);
const REQUIRED_KEYS = Object.freeze([
  'id',
  'platform',
  'owner',
  'sources',
  'viewports',
]);
const OPTIONAL_KEYS = Object.freeze([
  'excluded',
  'reason',
  'yieldsTo',
  'design',
]);
// Only dependency trees and dot-directories (.next, .turbo) are skipped: a
// declaration anywhere else under apps/ is part of the registry.
const SKIPPED_DIRS = new Set(['node_modules']);

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** Repo-relative paths of every screen declaration under `apps/`, sorted. */
function findScreenDeclarations(repoRoot = DEFAULT_ROOT) {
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
      } else if (entry.name.endsWith(SCREEN_DECLARATION_SUFFIX)) {
        found.push(
          relative(repoRoot, join(dir, entry.name)).split(sep).join('/')
        );
      }
    }
  };
  walk(join(repoRoot, SCREEN_DECLARATION_ROOT));
  return found.sort();
}

/** @param {unknown} value */
const isStringList = value =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every(item => typeof item === 'string' && item.length > 0);

/** @param {string} source */
const declarationDir = source =>
  source.endsWith('/') ? source.slice(0, -1) : dirname(source);

/** @param {string} a @param {string} b */
const sourcesOverlap = (a, b) => {
  const prefix = (/** @type {string} */ s) => (s.endsWith('/') ? s : `${s}/`);
  return a === b || a.startsWith(prefix(b)) || b.startsWith(prefix(a));
};

/**
 * Parse one declaration. Returns the frozen registry entry (without
 * `yieldsTo`), its `yieldsTo`, and any issues with the file.
 * @param {string} path repo-relative declaration path
 * @param {string} text file contents
 */
function parseScreenDeclaration(path, text) {
  /** @type {string[]} */
  const issues = [];
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return {
      entry: null,
      yieldsTo: null,
      issues: [
        `${path}: invalid JSON (${/** @type {Error} */ (error).message})`,
      ],
    };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      entry: null,
      yieldsTo: null,
      issues: [`${path}: must be an object`],
    };
  }
  for (const key of Object.keys(raw)) {
    if (!REQUIRED_KEYS.includes(key) && !OPTIONAL_KEYS.includes(key))
      issues.push(`${path}: unknown key ${key}`);
  }
  for (const key of ['id', 'platform', 'owner']) {
    if (typeof raw[key] !== 'string' || raw[key] === '')
      issues.push(`${path}: ${key} must be a non-empty string`);
  }
  for (const key of ['sources', 'viewports']) {
    if (!isStringList(raw[key]))
      issues.push(`${path}: ${key} must be a non-empty list of strings`);
  }
  if (
    typeof raw.id === 'string' &&
    !path.endsWith(`/${raw.id}${SCREEN_DECLARATION_SUFFIX}`)
  )
    issues.push(
      `${path}: file name must be ${raw.id}${SCREEN_DECLARATION_SUFFIX}`
    );
  if (
    isStringList(raw.sources) &&
    dirname(path) !== declarationDir(raw.sources[0])
  )
    issues.push(
      `${path}: must sit next to its first source (${declarationDir(raw.sources[0])}/)`
    );
  if ('excluded' in raw && raw.excluded !== true)
    issues.push(`${path}: excluded may only be true`);
  if ('reason' in raw && raw.excluded !== true)
    issues.push(`${path}: reason is only for excluded screens`);
  if (
    'yieldsTo' in raw &&
    (typeof raw.yieldsTo !== 'string' || raw.yieldsTo === '')
  )
    issues.push(`${path}: yieldsTo must be a screen id`);
  if (
    'design' in raw &&
    !(typeof raw.design === 'string' && raw.design.trim()) &&
    !(
      raw.design &&
      typeof raw.design === 'object' &&
      !Array.isArray(raw.design) &&
      Object.keys(raw.design).length > 0 &&
      Object.entries(raw.design).every(
        ([file, layout]) =>
          isStringList(raw.sources) &&
          raw.sources.some(
            source =>
              file === source ||
              (source.endsWith('/') && file.startsWith(source))
          ) &&
          typeof layout === 'string' &&
          layout.trim()
      )
    )
  ) {
    issues.push(
      `${path}: design must name a layout or map source files to layouts`
    );
  }
  if (issues.length > 0) return { entry: null, yieldsTo: null, issues };
  const entry = Object.freeze({
    id: raw.id,
    platform: raw.platform,
    owner: raw.owner,
    sources: raw.sources,
    viewports: raw.viewports,
    ...('design' in raw ? { design: raw.design } : {}),
    ...(raw.excluded ? { excluded: true, reason: raw.reason } : {}),
  });
  return { entry, yieldsTo: raw.yieldsTo ?? null, issues };
}

/** @param {{ id: string, platform: string, excluded?: boolean }} entry */
const orderKey = entry => {
  const platform = PLATFORM_ORDER.indexOf(entry.platform);
  return [
    entry.excluded ? 1 : 0,
    platform < 0 ? PLATFORM_ORDER.length : platform,
  ];
};

/**
 * Order entries and check overlaps.
 * @param {{ entry: any, yieldsTo: string | null, path: string }[]} parsed
 */
function orderScreenEntries(parsed) {
  /** @type {string[]} */
  const issues = [];
  const sorted = [...parsed].sort((a, b) => {
    const [ae, ap] = orderKey(a.entry);
    const [be, bp] = orderKey(b.entry);
    if (ae !== be) return ae - be;
    if (ap !== bp) return ap - bp;
    return a.entry.id < b.entry.id ? -1 : a.entry.id > b.entry.id ? 1 : 0;
  });
  const byId = new Map(sorted.map(item => [item.entry.id, item]));
  const order = sorted.map(item => item.entry.id);
  for (const item of sorted) {
    if (!item.yieldsTo) continue;
    const target = byId.get(item.yieldsTo);
    if (!target || target === item) {
      issues.push(
        `${item.path}: yieldsTo names unknown screen ${item.yieldsTo}`
      );
      continue;
    }
    if (target.yieldsTo === item.entry.id) {
      issues.push(
        `${item.path}: ${item.entry.id} and ${item.yieldsTo} yield to each other`
      );
      continue;
    }
    const at = order.indexOf(item.entry.id);
    if (at < order.indexOf(item.yieldsTo)) {
      order.splice(at, 1);
      order.splice(order.indexOf(item.yieldsTo) + 1, 0, item.entry.id);
    }
  }
  const gated = sorted.filter(item => !item.entry.excluded);
  for (let i = 0; i < gated.length; i += 1) {
    for (let j = i + 1; j < gated.length; j += 1) {
      const a = gated[i];
      const b = gated[j];
      const shared = a.entry.sources.find((/** @type {string} */ s) =>
        b.entry.sources.some((/** @type {string} */ t) => sourcesOverlap(s, t))
      );
      if (!shared) continue;
      if (a.yieldsTo === b.entry.id || b.yieldsTo === a.entry.id) continue;
      issues.push(
        `screens ${a.entry.id} and ${b.entry.id} both claim ${shared}; add "yieldsTo" to one declaration`
      );
    }
  }
  return {
    entries: order.map(id => /** @type {any} */ (byId.get(id)).entry),
    issues,
  };
}

/**
 * Derive the registry from every declaration under `apps/`.
 * @param {{ repoRoot?: string }} [options]
 * @returns {{ registry: readonly object[], issues: string[], declarations: string[] }}
 */
export function loadScreenRegistry({ repoRoot = DEFAULT_ROOT } = {}) {
  const declarations = findScreenDeclarations(repoRoot);
  /** @type {string[]} */
  const issues = [];
  const parsed = [];
  for (const path of declarations) {
    const result = parseScreenDeclaration(
      path,
      readFileSync(join(repoRoot, path), 'utf8')
    );
    issues.push(...result.issues);
    if (result.entry) parsed.push({ ...result, path });
  }
  const ordered = orderScreenEntries(parsed);
  issues.push(...ordered.issues);
  return {
    registry: Object.freeze(ordered.entries),
    issues,
    declarations,
  };
}

const loaded = loadScreenRegistry();

/** @type {readonly object[]} */
export const SCREEN_REGISTRY = loaded.registry;
/** Declaration problems; the screen certification gate fails on any. */
export const SCREEN_REGISTRY_ISSUES = Object.freeze(loaded.issues);

const APP = 'apps/web/app/';
const BASELINE = 'scripts/invariants/screen-design.baseline.json';
const LAYOUTS = 'docs/design-system/layouts.json';
const layoutNames = new Set([
  'message',
  'list',
  'reading',
  'form',
  'app',
  'artist',
  'marketing',
  'step',
]);

const record = value =>
  value && typeof value === 'object' && !Array.isArray(value);
const nonempty = value => typeof value === 'string' && value.trim().length > 0;

function git(repoRoot, ...args) {
  return execFileSync('git', args, {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
}

/** HTML response declarations, including a Content-Type that selects HTML conditionally. */
export function isDesignPage(path, read) {
  if (!path.startsWith(APP)) return false;
  if (
    /\/(?:page|error|global-error|not-found|loading)\.(?:tsx?|jsx?)$/.test(path)
  )
    return true;
  if (!path.startsWith(`${APP}api/`) || !/\/route\.(?:tsx?|jsx?)$/.test(path))
    return false;
  const source = read(path);
  return /\bcontent-type['"`]?\s*(?::|,)\s*[^,}]{0,200}?['"`]text\/html\b/i.test(
    source
  );
}

function readLayouts(repoRoot, read, issues) {
  const layouts = JSON.parse(read(LAYOUTS));
  if (!record(layouts)) throw new Error(`${LAYOUTS} must be an object`);
  const approved = new Set();
  for (const [name, layout] of Object.entries(layouts)) {
    if (!layoutNames.has(name)) {
      issues.push(`${LAYOUTS}: unknown design layout "${name}"`);
      continue;
    }
    const picture = layout?.picture;
    const localPicture =
      typeof picture === 'string' &&
      /^docs\/[\w./-]+\.(?:png|jpe?g|webp)$/.test(picture) &&
      !picture.split('/').includes('..') &&
      existsSync(resolve(repoRoot, picture)) &&
      statSync(resolve(repoRoot, picture)).isFile();
    // A Linear comment permalink locates the approved figures without relying
    // on expiring attachment URLs. The approval itself is reviewed in the PR.
    const linearPicture =
      typeof picture === 'string' &&
      /^https:\/\/linear\.app\/jovie\/issue\/JOV-\d+#comment-[\da-f-]{36}$/.test(
        picture
      );
    if (!localPicture && !linearPicture) {
      issues.push(`${LAYOUTS}: "${name}" is missing approved picture`);
    } else if (
      !nonempty(layout.approvedBy) ||
      !nonempty(layout.approvedAt) ||
      !Number.isFinite(Date.parse(layout.approvedAt)) ||
      !Array.isArray(layout.states) ||
      layout.states.length === 0 ||
      !layout.states.every(nonempty)
    ) {
      issues.push(
        `${LAYOUTS}: "${name}" needs approver, approval date and required states`
      );
    } else {
      approved.add(name);
    }
  }
  return approved;
}

function readBaseline(text) {
  const baseline = JSON.parse(text);
  if (
    !Array.isArray(baseline?.pages) ||
    !baseline.pages.every(nonempty) ||
    new Set(baseline.pages).size !== baseline.pages.length ||
    baseline.total !== baseline.pages.length
  ) {
    throw new Error(`${BASELINE}: total must match the unique page paths`);
  }
  return baseline;
}

export function auditScreenDesign({
  repoRoot,
  baseSha,
  classify,
  changedFiles,
}) {
  const read = path => readFileSync(resolve(repoRoot, path), 'utf8');
  const issues = [];
  const approved = readLayouts(repoRoot, read, issues);
  const baseline = readBaseline(read(BASELINE));
  const baseTree = git(repoRoot, 'merge-base', baseSha, 'HEAD').trim();
  const priorPath = git(
    repoRoot,
    'ls-tree',
    '--name-only',
    baseTree,
    '--',
    BASELINE
  ).trim();
  const prior =
    priorPath && readBaseline(git(repoRoot, 'show', `${baseTree}:${BASELINE}`));
  if (prior) {
    const priorPages = new Set(prior.pages);
    if (baseline.pages.some(path => !priorPages.has(path))) {
      issues.push(
        `${BASELINE}: baseline has grown or added a page relative to the base commit`
      );
    }
  }
  const legacy = new Set(baseline.pages);
  const newPaths = new Set(
    changedFiles
      .filter(file => file.status === 'A' || file.status === 'C')
      .map(file => file.path)
  );
  const pages = [];
  const files = git(
    repoRoot,
    'ls-files',
    '-z',
    '--cached',
    '--others',
    '--exclude-standard',
    '--',
    APP
  );
  for (const path of [...new Set(files.split('\0').filter(Boolean))].sort()) {
    if (!existsSync(resolve(repoRoot, path)) || !isDesignPage(path, read))
      continue;
    const design = classify(path).entry?.design;
    const layout =
      record(design) && Object.hasOwn(design, path) ? design[path] : design;
    if (layout === 'none') {
      pages.push(path);
      if (!legacy.has(path) || newPaths.has(path)) {
        issues.push(`new page or added design debt ${path} cannot use "none"`);
      }
    } else if (!nonempty(layout)) {
      issues.push(`${path} must declare a design`);
    } else if (!approved.has(layout)) {
      issues.push(`${path} names unknown design layout "${layout}"`);
    }
  }
  if (issues.length) {
    issues.push(
      `Approved layouts: ${[...approved].join(', ') || '(none)'} in ${LAYOUTS}. This check cannot tell whether a page looks right. Use design-match for visual comparison.`
    );
  }
  return {
    issues,
    baseline: { total: pages.length, pages },
    shrink: pages.length < baseline.total,
  };
}

export function saveScreenDesignBaseline(repoRoot, baseline) {
  writeFileSync(
    resolve(repoRoot, BASELINE),
    `${JSON.stringify(baseline, null, 2)}\n`
  );
}

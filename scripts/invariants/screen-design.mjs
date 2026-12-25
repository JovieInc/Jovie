// @queue-drift-baseline {"baseline":"scripts/invariants/screen-design.baseline.json","semantic":"shrink-only","id":"screen-design","check":"pnpm screen-registration-gate","tighten":"pnpm screen-registration-gate --tighten"}
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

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

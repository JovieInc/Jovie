// @queue-drift-baseline {"baseline":"scripts/anti-slop/dead-doc-paths.baseline.json","semantic":"combine-safe"}
/**
 * Dead path ratchet for docs: a repo path a doc names (markdown link or
 * `backticked/path.ext`) must exist. Existing dead references are baselined
 * per file in dead-doc-paths.baseline.json and may only shrink; a doc may not
 * gain one. Fix the reference (or delete the stale doc), then run with
 * --write to lower the baseline.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeSkillFolderHash } from '../skill-governance-guard.mjs';
import {
  assertReferenceContract,
  REFERENCE_PACKS,
} from '../skill-packs/contract.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, '../..');
export const BASELINE_PATH = join(HERE, 'dead-doc-paths.baseline.json');
const DOC = /^(?:docs|canon|\.claude\/rules)\/.+\.md$|^[^/]+\.md$/u;
const OWNED_ROUTER = '.claude/skills/vercel-ecosystem/SKILL.md';
const UPSTREAM_ROOTS = Object.values(REFERENCE_PACKS).map(
  pack => `${pack.localPath}/`
);
/** Dated history, not instructions: old paths there are expected. */
const HISTORY = /(?:^|\/)CHANGELOG\.md$/u;
const LINK = /\]\(([^)\s]+)\)/gu;
const TICK = /`([\w.@-]+(?:\/[\w.@-]+)+\.[a-z]{1,5})`/giu;
/** Backticked paths are often written relative to the main app. */
const APP_ROOTS = ['', 'apps/web'];
const PLACEHOLDER = /\b(?:My[A-Z]\w*|Example\w*|example|foo|your-[\w-]+)\b/u;
const SKIP_TARGET = /^(?:[a-z][a-z+.-]*:|#|\/\/|node_modules\/)|[*<>{}$]|^~/iu;

/** Repo-relative refs a doc's text names; links resolve from the doc, ticks from either. */
export function referencesIn(text) {
  const refs = [];
  for (const match of text.matchAll(LINK)) {
    const target = match[1].split('#')[0].split('?')[0];
    if (target && !SKIP_TARGET.test(target) && !PLACEHOLDER.test(target))
      refs.push({ kind: 'link', target });
  }
  for (const match of text.matchAll(TICK))
    if (!SKIP_TARGET.test(match[1]) && !PLACEHOLDER.test(match[1]))
      refs.push({ kind: 'tick', target: match[1] });
  return refs;
}

export function deadRefs(root, file, text) {
  const dir = dirname(file);
  const dead = [];
  for (const ref of referencesIn(text)) {
    const fromDoc = normalize(join(dir, ref.target));
    const fromRoot = normalize(ref.target.replace(/^\.\//u, ''));
    const ok =
      existsSync(join(root, fromDoc)) ||
      (ref.kind === 'tick' &&
        APP_ROOTS.some(base => existsSync(join(root, base, fromRoot)))) ||
      (ref.target.startsWith('/') && existsSync(join(root, ref.target)));
    if (!ok) dead.push(ref.target);
  }
  return dead;
}

function verifiedUpstreamReferences(root) {
  try {
    const lock = JSON.parse(
      readFileSync(join(root, 'skills-lock.json'), 'utf8')
    );
    const errors = assertReferenceContract({
      root,
      lock,
      computeSkillFolderHash,
    });
    // Upstream examples and relative links describe their source repository.
    // Exempt only the exact pinned roots after provenance, hashes and scope
    // pass. Invalid or missing configuration leaves every file checked.
    return errors.length === 0 ? UPSTREAM_ROOTS : [];
  } catch {
    return [];
  }
}

export function scan(root = REPO_ROOT) {
  const files = execFileSync('git', ['ls-files', '-z'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  })
    .split('\0')
    .filter(
      file => (DOC.test(file) || file === OWNED_ROUTER) && !HISTORY.test(file)
    );
  const upstream = files.some(file =>
    UPSTREAM_ROOTS.some(prefix => file.startsWith(prefix))
  )
    ? verifiedUpstreamReferences(root)
    : [];
  const counts = {};
  for (const file of files) {
    if (upstream.some(prefix => file.startsWith(prefix))) continue;
    let text;
    try {
      text = readFileSync(join(root, file), 'utf8');
    } catch {
      continue;
    }
    const dead = deadRefs(root, file, text);
    if (dead.length) counts[file] = dead.length;
  }
  return counts;
}

export function compare(counts, baseline) {
  return Object.entries(counts)
    .filter(([file, n]) => n > (baseline[file] ?? 0))
    .map(([file, n]) => ({ file, now: n, allowed: baseline[file] ?? 0 }));
}

export function main(
  argv,
  { root = REPO_ROOT, baselinePath = BASELINE_PATH } = {}
) {
  const counts = scan(root);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  if (argv.includes('--write')) {
    const sorted = Object.fromEntries(Object.entries(counts).sort());
    writeFileSync(baselinePath, `${JSON.stringify(sorted, null, 2)}\n`);
    process.stdout.write(
      `dead-doc-paths: baseline written (${total} in ${Object.keys(counts).length} files)\n`
    );
    return 0;
  }
  const baseline = existsSync(baselinePath)
    ? JSON.parse(readFileSync(baselinePath, 'utf8'))
    : {};
  const grown = compare(counts, baseline);
  for (const g of grown) {
    const dead = deadRefs(
      root,
      g.file,
      readFileSync(join(root, g.file), 'utf8')
    );
    process.stderr.write(
      `dead-doc-paths ${g.file}: ${g.now} dead path refs (baseline ${g.allowed}): ${dead.join(', ')}. Fix the path or drop the stale line.\n`
    );
  }
  const allowed = Object.values(baseline).reduce((a, b) => a + b, 0);
  process.stdout.write(
    `dead-doc-paths: ${total} dead refs (baseline ${allowed})${total < allowed ? '; run --write to lower the baseline' : ''}\n`
  );
  return grown.length ? 1 : 0;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  process.exitCode = main(process.argv.slice(2));

/**
 * Prose ratchet: rules that code could enforce belong in code, not in text an
 * agent has to read and trust. Three counts may only shrink, per file:
 *
 * - sync comments: a code comment saying two things must match ("keep in
 *   sync", "must match") without naming the test or type that holds it. Derive one from the other instead (`z.enum(VALUES)`,
 *   `(typeof REGISTRY)[number]`, an exhaustive `satisfies`).
 * - prose rules: an imperative line ("never", "always", "must") in an agent
 *   doc that names no enforcer. Point it at the lint, test, hook or script
 *   that enforces it, or mark a genuine judgment call `<!-- judgment -->` so
 *   the reason why stays readable.
 * - registry docs: a hand-kept docs/ map, registry, inventory or index that
 *   restates code. Generate it (first lines say generated) or delete it.
 *
 * Baselines live in prose-ratchet/<metric>.json so each paydown slice edits
 * only its own file. Fix the offender, then run with --write to lower them.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compare } from './dead-doc-paths.mjs';

export { compare };

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, '../..');
export const BASELINE_DIR = join(HERE, 'prose-ratchet');

const CODE = /^(?:apps|packages)\/.+\.(?:ts|tsx|mts|cts|js|mjs)$/u;
const NOT_PRODUCT =
  /(?:\.(?:test|spec|stories)\.|\/(?:__tests__|tests?|e2e|fixtures?|generated)\/|\.d\.ts$|\.gen\.)/u;
const COMMENT = /^\s*(?:\/\/|\/\*|\*)/u;
/** A sync comment that names the test or type that holds it is already enforced. */
const SYNC_ENFORCED =
  /\b(?:test|verified|enforced|guard|satisfies|derived)\b/iu;
export const SYNC =
  /\b(?:keep(?:s|ing)?\b[^.]{0,30}\bin sync|kept in sync|in sync with|must (?:match|mirror|stay in sync))\b/iu;

const AGENT_DOC =
  /^(?:AGENTS\.md|CODEX\.md|DESIGN\.md|WORKFLOW\.md|LESSONS\.md|canon\/[^/]+\.md|\.claude\/rules\/[^/]+\.md|docs\/PR_FLOW\.md)$/u;
export const IMPERATIVE =
  /\b(?:MUST|must not|NEVER|[Nn]ever|ALWAYS|[Aa]lways|[Dd]o not|[Dd]on['’]t|forbidden|banned)\b/u;
/** A line that points at its enforcer: a code path, a package script or a gate name. */
export const ENFORCER =
  /[\w./-]+\.(?:mjs|cjs|js|ts|tsx|json|jsonl|ya?ml|sh|py|swift)\b|`pnpm [\w:-]+|\b(?:lint|biome|knip|hook|CI gate|ratchet|guard)\b/iu;
export const JUDGMENT = /<!--\s*judgment\b/iu;

const REGISTRY_DOC =
  /^docs\/(?:.+\/)?[^/]*(?:MAP|REGISTRY|INVENTORY|INDEX|map|registry|inventory|index)[^/]*\.md$/u;
const GENERATED = /generated|do not edit|auto-?gen/iu;

export function syncCommentCount(text) {
  let n = 0;
  for (const line of text.split('\n'))
    if (COMMENT.test(line) && SYNC.test(line) && !SYNC_ENFORCED.test(line))
      n += 1;
  return n;
}

export function proseRuleCount(text) {
  let n = 0;
  let fenced = false;
  for (const line of text.split('\n')) {
    if (/^\s*```/u.test(line)) fenced = !fenced;
    if (fenced) continue;
    if (IMPERATIVE.test(line) && !ENFORCER.test(line) && !JUDGMENT.test(line))
      n += 1;
  }
  return n;
}

export function isHandKeptRegistry(file, text) {
  return (
    REGISTRY_DOC.test(file) &&
    !GENERATED.test(text.split('\n').slice(0, 15).join('\n'))
  );
}

function tracked(root) {
  return execFileSync('git', ['ls-files', '-z'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  })
    .split('\0')
    .filter(Boolean);
}

function read(root, file) {
  try {
    return readFileSync(join(root, file), 'utf8');
  } catch {
    return null;
  }
}

/** { syncComments: {file: n}, proseRules: {file: n}, registryDocs: {file: 1} } */
export function scan(root = REPO_ROOT) {
  const out = { syncComments: {}, proseRules: {}, registryDocs: {} };
  for (const file of tracked(root)) {
    const code = CODE.test(file) && !NOT_PRODUCT.test(file);
    const doc = AGENT_DOC.test(file);
    const registry = REGISTRY_DOC.test(file);
    if (!code && !doc && !registry) continue;
    const text = read(root, file);
    if (text === null) continue;
    if (code) {
      const n = syncCommentCount(text);
      if (n) out.syncComments[file] = n;
    }
    if (doc) {
      const n = proseRuleCount(text);
      if (n) out.proseRules[file] = n;
    }
    if (registry && isHandKeptRegistry(file, text)) out.registryDocs[file] = 1;
  }
  return out;
}

export const METRICS = Object.freeze({
  syncComments:
    'code comments saying two things must match; derive one from the other',
  proseRules:
    'imperative agent-doc lines naming no enforcer; link the lint/test/script, convert the rule to one, or mark a real judgment call <!-- judgment -->',
  registryDocs:
    'hand-kept docs maps/registries/inventories; generate them or delete them',
});

const sum = o => Object.values(o).reduce((a, b) => a + b, 0);

export function main(
  argv,
  { root = REPO_ROOT, baselineDir = BASELINE_DIR } = {}
) {
  const counts = scan(root);
  const write = argv.includes('--write');
  let failed = false;
  for (const metric of Object.keys(METRICS)) {
    const path = join(baselineDir, `${metric}.json`);
    const now = counts[metric];
    if (write) {
      const sorted = Object.fromEntries(Object.entries(now).sort());
      writeFileSync(path, `${JSON.stringify(sorted, null, 2)}\n`);
      process.stdout.write(
        `prose-ratchet ${metric}: baseline written (${sum(now)})\n`
      );
      continue;
    }
    const baseline = existsSync(path)
      ? JSON.parse(readFileSync(path, 'utf8'))
      : {};
    const grown = compare(now, baseline);
    for (const g of grown)
      process.stderr.write(
        `prose-ratchet ${metric} ${g.file}: ${g.now} (baseline ${g.allowed}). ${METRICS[metric]}.\n`
      );
    failed ||= grown.length > 0;
    const allowed = sum(baseline);
    process.stdout.write(
      `prose-ratchet ${metric}: ${sum(now)} (baseline ${allowed})${sum(now) < allowed ? '; run --write to lower the baseline' : ''}\n`
    );
  }
  return failed ? 1 : 0;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  process.exitCode = main(process.argv.slice(2));

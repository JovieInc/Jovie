// @queue-drift-baseline {"baseline":"scripts/invariants/segment-language/baseline.gen.json","semantic":"shrink-only","id":"segment-language","check":"node scripts/invariants/segment-language/check.mjs","tighten":"node scripts/invariants/segment-language/check.mjs --tighten"}
// Segment-language guard (JOV-9679). In-app string literals that use music
// segment words must come from the tagged registry
// (apps/web/lib/creator/segment-registry.ts). Existing hits ratchet per file
// and term: a file may never gain hits, removing one passes without a
// baseline edit, and `--tighten` lowers entries afterwards.
//   node scripts/invariants/segment-language/check.mjs [--write-baseline|--tighten]
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  announceShrink,
  compareToBaseline,
  tightenBaseline,
} from '../../lib/shrink-only-baseline.mjs';
import { extractCopyTexts } from '../icp-language/match.mjs';

export const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const BASELINE_RELATIVE =
  'scripts/invariants/segment-language/baseline.gen.json';
const EXT = /\.(?:ts|tsx)$/u;
const SKIP =
  /\.(?:test|spec|stories)\.[cm]?[jt]sx?$|\/__tests__\/|\/__mocks__\//u;
const SKIP_DIRS = new Set(['node_modules', '.next', 'dist', 'coverage']);
const LITERAL = /(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/gu;
// A literal is user- or agent-facing prose when it holds a space and a letter.
const PROSE = /[A-Za-z]+\s+[A-Za-z]+/u;

export function loadConfig() {
  return JSON.parse(
    readFileSync(
      join(REPO_ROOT, 'scripts/invariants/segment-language/config.json'),
      'utf8'
    )
  );
}

export function termRegex(terms) {
  const body = terms
    .map(t => t.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&').replace(/ /gu, '\\s+'))
    .join('|');
  return new RegExp(`\\b(?:${body})(?:s|es)?\\b`, 'iu');
}

const sha = text => createHash('sha1').update(text).digest('hex').slice(0, 10);

/** Violation ids for one source file: `term:path:hash(literal)`. */
export function violationsInSource(source, path, config) {
  const re = termRegex(config.terms);
  const ids = new Map();
  const texts = [];
  for (const line of source.split('\n')) {
    const trimmed = line.trim();
    if (/^(?:\/\/|\*|\/\*|import\s)/u.test(trimmed)) continue;
    for (const match of line.matchAll(LITERAL)) {
      texts.push(match[2]);
    }
  }
  // Reuse the ICP extractor for complete multiline literals; its JSX pieces
  // have already been flattened to one line and do not expand this scan.
  texts.push(...extractCopyTexts(source).filter(text => text.includes('\n')));
  for (const text of texts) {
    if (!PROSE.test(text)) continue;
    const hit = re.exec(text);
    if (!hit) continue;
    const term = hit[0].toLowerCase().replace(/\s+/gu, ' ');
    ids.set(`${term}:${path}:${sha(text)}`, text.slice(0, 80));
  }
  return ids;
}

function walk(dir, out) {
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    if (SKIP_DIRS.has(name)) continue;
    const abs = join(dir, name);
    const stat = statSync(abs);
    if (stat.isDirectory()) walk(abs, out);
    else if (EXT.test(name) && !SKIP.test(abs)) out.push(abs);
  }
}

export function scanSegmentLanguage(
  repoRoot = REPO_ROOT,
  config = loadConfig()
) {
  const files = [];
  for (const root of config.roots) walk(join(repoRoot, root), files);
  files.sort();
  const counts = {};
  for (const abs of files) {
    const rel = relative(repoRoot, abs).split('\\').join('/');
    if (config.exemptPrefixes.some(p => rel.startsWith(p))) continue;
    const found = violationsInSource(readFileSync(abs, 'utf8'), rel, config);
    const perTerm = {};
    for (const id of found.keys()) {
      const term = id.slice(0, id.indexOf(':'));
      perTerm[term] = (perTerm[term] ?? 0) + 1;
    }
    if (Object.keys(perTerm).length > 0) {
      counts[rel] = Object.fromEntries(
        Object.entries(perTerm).sort(([a], [b]) => (a < b ? -1 : 1))
      );
    }
  }
  return { counts, files: files.length };
}

const total = counts =>
  Object.values(counts).reduce(
    (sum, perTerm) => sum + Object.values(perTerm).reduce((a, b) => a + b, 0),
    0
  );

export function readBaseline(repoRoot = REPO_ROOT) {
  return JSON.parse(readFileSync(join(repoRoot, BASELINE_RELATIVE), 'utf8'));
}

export function checkSegmentLanguage(repoRoot = REPO_ROOT, options = {}) {
  const scanned =
    options.scanned ?? scanSegmentLanguage(repoRoot, options.config);
  const recorded = options.recorded ?? readBaseline(repoRoot);
  const { growth, shrink } = compareToBaseline(scanned.counts, recorded);
  const failures = growth.map(
    ({ path: [file, term], count, baseline }) =>
      `${file}: ${count} untagged "${term}" string(s), baseline ${baseline}. Move segment copy into the tagged registry or make it neutral.`
  );
  return { failures, shrink, count: total(scanned.counts) };
}

function writeBaseline(counts) {
  writeFileSync(
    join(REPO_ROOT, BASELINE_RELATIVE),
    `${JSON.stringify(counts, null, 2)}\n`
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--write-baseline')) {
    const { counts } = scanSegmentLanguage();
    writeBaseline(counts);
    process.stdout.write(
      `segment-language: wrote baseline count ${total(counts)}\n`
    );
  } else if (process.argv.includes('--tighten')) {
    const { counts } = scanSegmentLanguage();
    const { baseline, tightened } = tightenBaseline(counts, readBaseline());
    if (tightened.length > 0) writeBaseline(baseline);
    process.stdout.write(
      `segment-language: tightened ${tightened.length} entries\n`
    );
  }
  const result = checkSegmentLanguage();
  if (result.failures.length > 0) {
    process.stderr.write(
      `Segment words in in-app copy must come from the tagged registry (apps/web/lib/creator/segment-registry.ts).\n${result.failures.join('\n')}\n`
    );
    process.exitCode = 1;
  } else {
    announceShrink('segment-language', result.shrink);
    process.stdout.write(
      `segment-language: ok (${result.count} baselined, shrink-only)\n`
    );
  }
}

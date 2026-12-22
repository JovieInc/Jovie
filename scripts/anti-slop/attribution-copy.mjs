/**
 * Jovie's credit on fan-facing pages reads "Powered by Jovie" (or a short CTA
 * such as "Claim yours"), never "Made with Jovie". "Made with" reads as a
 * website builder, and the founder has had to repeat this rule. This check
 * fails any shipped copy in apps/ or packages/ (web, CLI, email templates,
 * native apps) that brings the phrase back.
 *
 * The baseline is empty: the paydown that added this check removed every
 * existing instance, so any hit is a new violation.
 *
 *   node scripts/anti-slop/attribution-copy.mjs          whole repo (CI)
 *   node scripts/anti-slop/attribution-copy.mjs --text "copy to check"
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { REPO_ROOT } from './lib.mjs';

/** "Made with Jovie" in any casing or spacing, also "made-with-jovie". */
export const BANNED_ATTRIBUTION = /\bmade[\s_-]+with[\s_-]+jovie\b/giu;

export const SCANNED_ROOTS = Object.freeze(['apps', 'packages']);

/** This guard and its tests hold deliberate negative examples. */
const GUARD_SOURCES = new Set([
  'scripts/anti-slop/attribution-copy.mjs',
  'scripts/anti-slop/attribution-copy.test.mjs',
]);

/** Every banned attribution in one piece of text, with 1-based line numbers. */
export function findBannedAttribution(text) {
  const hits = [];
  text.split('\n').forEach((line, index) => {
    for (const match of line.matchAll(BANNED_ATTRIBUTION)) {
      hits.push({ line: index + 1, text: match[0] });
    }
  });
  return hits;
}

/** Tracked files under the scanned roots that contain the phrase. */
export function scanRepo(root = REPO_ROOT) {
  let output = '';
  try {
    output = execFileSync(
      'git',
      [
        'grep',
        '-n',
        '-I',
        '-i',
        '-E',
        'made[[:space:]_-]+with[[:space:]_-]+jovie',
        '--',
        ...SCANNED_ROOTS,
      ],
      { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
    );
  } catch (error) {
    // git grep exits 1 when nothing matches.
    if (error.status === 1) return [];
    throw error;
  }
  return output
    .split('\n')
    .filter(Boolean)
    .map(row => {
      const [file, line, ...rest] = row.split(':');
      return { file, line: Number(line), text: rest.join(':').trim() };
    })
    .filter(hit => !GUARD_SOURCES.has(hit.file))
    .filter(hit => findBannedAttribution(hit.text).length > 0);
}

function main(argv) {
  const textIndex = argv.indexOf('--text');
  const hits =
    textIndex >= 0
      ? findBannedAttribution(argv[textIndex + 1] ?? '').map(hit => ({
          file: '<text>',
          ...hit,
        }))
      : scanRepo();
  if (hits.length === 0) {
    console.log('attribution-copy: no "Made with Jovie" copy found.');
    return 0;
  }
  console.error(
    'attribution-copy: Jovie\'s credit says "Powered by Jovie" or a short CTA like "Claim yours", never "Made with Jovie":'
  );
  for (const hit of hits) {
    console.error(`  ${hit.file}:${hit.line}  ${hit.text}`);
  }
  return 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}

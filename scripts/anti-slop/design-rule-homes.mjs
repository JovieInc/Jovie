// @queue-drift-baseline {"baseline":"scripts/anti-slop/design-rule-homes.baseline.json","semantic":"combine-safe"}
/**
 * One home per design rule (JOV design-doc audit, 2026-12-14).
 *
 * Design guidance drifted because the same rule was restated in many docs and
 * the copies disagreed: three editorial-card radii, a 13px app default after
 * the 12px change, "Pen is the master canvas" after code took ownership, grid
 * lines listed as an allowed cue. Each topic below names its one home and the
 * fingerprints of a copied or contradicting rule. A doc outside the home may
 * link to the home; it may not restate the rule.
 *
 * Ratchet: existing hits are baselined per file in
 * design-rule-homes.baseline.json and may only shrink. A doc may not gain a
 * hit, and a new doc starts at zero. Move the rule to its home (or delete the
 * stale line), then run with --write to lower the baseline.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, '../..');
export const BASELINE_PATH = join(HERE, 'design-rule-homes.baseline.json');

/** Prose that agents read as design guidance. */
const DOC =
  /^(?:docs|canon|\.claude|agentos|architecture|\.design-sync[^/]*)\/.+\.(?:md|mdc|txt|tmpl)$|^\.agents\/skills\/gstack\/(?:design|plan-design)[^/]*\/.+\.(?:md|tmpl)$|^apps\/[^/]+\/(?:AGENTS|CLAUDE)\.md$|^[^/]+\.md$/u;
/** Upstream vendor copies, dated history and point-in-time audit snapshots. */
const SKIP =
  /^docs\/vendor\/|(?:^|\/)CHANGELOG\.md$|^docs\/design-system\/(?:drift-audit-|DRIFT_LEDGER_BASELINE_REVIEW|uploaded-pen-corpus-audit|pen-production-audit)/u;

/**
 * Topics. `homes` may state the rule; everyone else links to the first home.
 * `fingerprints` match one line each.
 */
export const TOPICS = Object.freeze([
  {
    id: 'accent-hex',
    rule: 'Accent hexes are restated only in the color source and its contract.',
    homes: [
      'apps/web/design/ziawi-color-sot.json',
      'DESIGN.md',
      'docs/design-system/DETAILS.md',
      'docs/llms-design-manifest.txt',
    ],
    fingerprints: [/#(?:11AFFF|FF7800|3FAFF3|A789F0|EB6AC6)\b/iu],
  },
  {
    id: 'value-table',
    rule: 'Radius, type-size and shadow value tables live in DETAILS.md.',
    homes: ['docs/design-system/DETAILS.md'],
    fingerprints: [
      /^\|\s*`?(?:--)?(?:radius|rounded)-[\w-]+`?\s*\|\s*\d+px/u,
      /^\|\s*`?(?:--)?text-(?:app|2xs|3xs|mid)`?\s*\|\s*\d+px/u,
    ],
  },
  {
    id: 'app-default-13px',
    rule: 'The app default text size is the DETAILS.md app scale (12px since 2026-09-27).',
    homes: ['docs/design-system/DETAILS.md'],
    fingerprints: [
      /\b13px\b[^\n]{0,40}\bdefault\b|\bdefault\b[^\n]{0,40}\b13px\b|13px is the base/iu,
    ],
  },
  {
    id: 'pen-master',
    rule: 'Code owns tokens and behavior; Pen is optional design reps (DESIGN.md, 2026-12-07).',
    homes: ['DESIGN.md'],
    fingerprints: [
      /\bPen\b[^.\n]{0,30}\b(?:is|stays|remains)\s+(?:the\s+)?(?:master(?:\s+(?:design\s+)?canvas)?|(?:publishable\s+)?(?:design\s+)?SoT|source of truth)\b|Master design canvas/iu,
    ],
  },
  {
    id: 'fully-rounded-media',
    rule: 'Images and editorial cards are never fully round (canon/TRUTH.md, ASR-059).',
    homes: ['docs/design-system/anti-slop-rules.json'],
    allow: /\b(?:never|no|not|banned)\b[^.\n]{0,25}fully rounded/iu,
    fingerprints: [
      /fully rounded corners|(?:card|image|photo|media)s?\b[^.\n]{0,30}\bfully rounded\b(?![^.\n]{0,20}pill)/iu,
    ],
  },
  {
    id: 'grid-lines-allowed',
    rule: 'No grid lines ever (canon/TRUTH.md).',
    homes: [],
    allow:
      /\b(?:never|no|not|banned)\b[^.\n]{0,25}grid lines|grid lines[^.\n]{0,15}\b(?:banned|never)\b/iu,
    fingerprints: [
      /felt[^.\n]{0,60}\bgrid lines\b|\bgrid lines\b[^.\n]{0,40}\bfelt\b|\bone visible grid\b|hairline guides on the content edges/iu,
    ],
  },
  {
    id: 'motion-minimum',
    rule: 'Motion must be earned; zero motion is valid (motion-policy.ts).',
    homes: [],
    fingerprints: [
      /\b\d-\d intentional (?:motions|animations)\b[^\n]{0,20}\bminimum\b/iu,
    ],
  },
  {
    id: 'app-heading-title-case',
    rule: 'App headings (H1-H4, section and dialog titles) use sentence case (DETAILS.md casing table, Tim 2026-12-14).',
    homes: ['docs/design-system/DETAILS.md'],
    allow: /sentence[- ]case/iu,
    fingerprints: [
      /\bheadings?\b[^.\n]{0,40}\b(?:stay|use|in)\s+Title Case|Title Case heading|Headings? \(H1-H4[^|\n]*\|\s*Title Case/iu,
    ],
  },
  {
    id: 'rail-pushes-route',
    rule: 'The right rail floats over the main canvas and never narrows the route (shell-ia.md, Tim 2026-12-14).',
    homes: ['docs/design-system/shell-ia.md'],
    allow: /\bnever\b/iu,
    fingerprints: [
      /\brail\b[^.\n]{0,60}\b(?:pushes|narrows|squeez\w*)\b[^.\n]{0,30}\b(?:route|content|table|canvas)\b|dropping the lowest-priority columns/iu,
    ],
  },
  {
    id: 'centred-glow',
    rule: 'An accent glow sits off-centre as a lit wedge, one hue (ui.md accent rule 7, Tim 2026-12-14).',
    homes: ['.claude/rules/ui.md'],
    fingerprints: [
      /\bcent(?:er|re)d accent\b|\b(?:Ion|accent) at its cent(?:er|re)\b|centered on the exact token/iu,
    ],
  },
  {
    id: 'fixed-media-radius',
    rule: 'Media radius scales with the asset size (DESIGN.md lock 4, Tim 2026-12-14).',
    homes: ['DESIGN.md'],
    fingerprints: [
      /\bone (?:canonical )?(?:12 ?px )?media radius\b|\bcanonical media radius\b|media radius[^.\n]{0,20}--radius-lg|--radius-lg`?,? 12 ?px/iu,
    ],
  },
  {
    id: 'decorative-rotation',
    rule: 'Rotate accents only to encode distinct series or values; one highlighted item gets one accent (ui.md accent rule 4, Tim 2026-12-14).',
    homes: ['.claude/rules/ui.md'],
    fingerprints: [
      /\bpeers rotate\b|\beach item gets exactly one accent, rotating\b|\bion, ultra, pulse,? (?:and )?orange\b/iu,
    ],
  },
]);

export function hitsIn(file, text) {
  const hits = [];
  const lines = text.split('\n');
  for (const topic of TOPICS) {
    if (topic.homes.includes(file)) continue;
    lines.forEach((line, index) => {
      if (topic.allow?.test(line)) return;
      if (topic.fingerprints.some(re => re.test(line)))
        hits.push({ topic: topic.id, line: index + 1 });
    });
  }
  return hits;
}

export function docFiles(root = REPO_ROOT) {
  return (
    execFileSync('git', ['ls-files', '-z'], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
    })
      .split('\0')
      .filter(file => DOC.test(file) && !SKIP.test(file))
      // A symlinked skill would count its target twice.
      .filter(file => {
        try {
          return !lstatSync(join(root, file)).isSymbolicLink();
        } catch {
          return false;
        }
      })
  );
}

/** { file: { topic: count } } */
export function scan(root = REPO_ROOT) {
  const counts = {};
  for (const file of docFiles(root)) {
    let text;
    try {
      text = readFileSync(join(root, file), 'utf8');
    } catch {
      continue;
    }
    for (const hit of hitsIn(file, text)) {
      counts[file] ??= {};
      counts[file][hit.topic] = (counts[file][hit.topic] ?? 0) + 1;
    }
  }
  return counts;
}

export function compare(counts, baseline) {
  const grown = [];
  for (const [file, topics] of Object.entries(counts))
    for (const [topic, n] of Object.entries(topics)) {
      const allowed = baseline[file]?.[topic] ?? 0;
      if (n > allowed) grown.push({ file, topic, now: n, allowed });
    }
  return grown;
}

const total = counts =>
  Object.values(counts).reduce(
    (sum, topics) => sum + Object.values(topics).reduce((a, b) => a + b, 0),
    0
  );

export function main(
  argv,
  { root = REPO_ROOT, baselinePath = BASELINE_PATH } = {}
) {
  const counts = scan(root);
  if (argv.includes('--write')) {
    const sorted = Object.fromEntries(
      Object.entries(counts)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([file, topics]) => [
          file,
          Object.fromEntries(Object.entries(topics).sort()),
        ])
    );
    writeFileSync(baselinePath, `${JSON.stringify(sorted, null, 2)}\n`);
    process.stdout.write(
      `design-rule-homes: baseline written (${total(counts)} in ${Object.keys(counts).length} files)\n`
    );
    return 0;
  }
  const baseline = existsSync(baselinePath)
    ? JSON.parse(readFileSync(baselinePath, 'utf8'))
    : {};
  const grown = compare(counts, baseline);
  for (const g of grown) {
    const topic = TOPICS.find(t => t.id === g.topic);
    const lines = hitsIn(g.file, readFileSync(join(root, g.file), 'utf8'))
      .filter(h => h.topic === g.topic)
      .map(h => h.line);
    const home = topic.homes[0] ?? 'canon/TRUTH.md';
    process.stderr.write(
      `design-rule-homes ${g.file}:${lines.join(',')} [${g.topic}] ${g.now} (baseline ${g.allowed}). ${topic.rule} Link to ${home} instead of restating it.\n`
    );
  }
  const now = total(counts);
  const allowed = total(baseline);
  process.stdout.write(
    `design-rule-homes: ${now} restated or contradicting design rules (baseline ${allowed})${now < allowed ? '; run --write to lower the baseline' : ''}\n`
  );
  return grown.length ? 1 : 0;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  process.exitCode = main(process.argv.slice(2));

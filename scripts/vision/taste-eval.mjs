/**
 * Agreement test for the taste critic (exit test for slice 1, Dec 19 2026).
 *
 * The held-out set is the rows in Tim's verdict ledger with split "heldout"
 * (frozen at HELDOUT_TARGET; retrieval never sees them). For each held-out
 * row with an image, the critic runs twice: rules only, then rules plus Tim's
 * nearest calls. Agreement is the share of rows where the critic's keep, kill
 * or fix matches Tim's. A failed or unparseable review counts as a miss.
 *
 * Bar: retrieval agreement >= 85%, and Tim's corrections per reviewed asset
 * (fix + kill calls / distinct assets, per day) at most half the Dec 4
 * baseline.
 *
 *   node scripts/vision/taste-eval.mjs status
 *   node scripts/vision/taste-eval.mjs corrections --from 2026-12-18 [--to 2026-12-19]
 *   node scripts/vision/taste-eval.mjs run [--modes rules,retrieval] [--write]
 *
 * Needs JOVIE_TASTE_LEDGER (Tim's private ledger); --write saves the report
 * beside it, never in the repo.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO_ROOT } from '../invariants/art-direction/paths.mjs';
import {
  HELDOUT_TARGET,
  privateLedger,
  readAllTasteLabels,
  resolveImage,
} from '../invariants/art-direction/taste-labels.mjs';
import { CRITIC_MODEL, reviewImage } from './taste-critic.mjs';
import { imageVectors, timVerdict } from './taste-library.mjs';

export const BASELINE_DATE = '2026-12-04';
export const EXIT = Object.freeze({
  date: '2026-12-19',
  agreement: 0.85,
  correctionsFactor: 0.5,
});

export const heldoutRows = rows => rows.filter(r => r.split === 'heldout');

/** Tim's corrections per asset over a date range (inclusive): fix + kill calls / distinct assets. */
export function correctionsPerAsset(rows, { from, to = from }) {
  const window = rows.filter(
    r => (r.by ?? 'tim') === 'tim' && r.date && r.date >= from && r.date <= to
  );
  const assets = new Set(window.map(r => r.asset ?? r.id));
  const corrections = window.filter(r => r.verdict !== 'approve').length;
  return {
    from,
    to,
    calls: window.length,
    corrections,
    assets: assets.size,
    perAsset: assets.size ? corrections / assets.size : null,
  };
}

/** Agreement for one mode. results: Map of row id → critic result. */
export function agreement(rows, results) {
  const judged = rows.filter(r => r.image);
  const misses = [];
  let matches = 0;
  for (const row of judged) {
    const result = results.get(row.id);
    if (result?.ok && result.verdict === timVerdict(row.verdict)) matches += 1;
    else
      misses.push({
        id: row.id,
        tim: timVerdict(row.verdict),
        critic: result?.ok
          ? result.verdict
          : `failed: ${result?.error ?? 'not run'}`,
      });
  }
  return {
    judged: judged.length,
    matches,
    rate: judged.length ? matches / judged.length : null,
    misses,
    needsImage: rows.filter(r => !r.image).map(r => r.id),
  };
}

/** Pass or fail against the Dec 19 bar, with every reason it fails. */
export function exitCheck({ retrievalRate, heldoutJudged, baseline, window }) {
  const reasons = [];
  if (heldoutJudged < HELDOUT_TARGET)
    reasons.push(
      `only ${heldoutJudged} of ${HELDOUT_TARGET} held-out calls have images to judge`
    );
  if (retrievalRate === null || retrievalRate < EXIT.agreement)
    reasons.push(
      `retrieval agreement ${retrievalRate === null ? 'not measured' : `${(retrievalRate * 100).toFixed(1)}%`} is under ${EXIT.agreement * 100}%`
    );
  if (
    window?.perAsset === null ||
    window?.perAsset === undefined ||
    baseline.perAsset === null ||
    window.perAsset > baseline.perAsset * EXIT.correctionsFactor
  )
    reasons.push(
      `corrections per asset ${window?.perAsset?.toFixed?.(2) ?? 'not measured'} is above half the Dec 4 baseline (${baseline.perAsset?.toFixed(2)})`
    );
  return { pass: reasons.length === 0, reasons };
}

export function status(rows) {
  const held = heldoutRows(rows);
  return {
    heldout: held.length,
    heldoutTarget: HELDOUT_TARGET,
    heldoutWithImages: held.filter(r => r.image).length,
    library: rows.filter(
      r => r.split !== 'heldout' && (r.by ?? 'tim') === 'tim'
    ).length,
    libraryWithImages: rows.filter(
      r => r.split !== 'heldout' && (r.by ?? 'tim') === 'tim' && r.image
    ).length,
    baseline: correctionsPerAsset(rows, { from: BASELINE_DATE }),
  };
}

/**
 * Run the critic over the held-out set. Sequential on purpose: one model call at a time.
 *
 * @param {{ root?: string, rows?: Array<Record<string, any>>, modes?: string[], transport?: (request: Record<string, any>) => Promise<string>, model?: string }} [options]
 */
export async function runEval({
  root = REPO_ROOT,
  rows = readAllTasteLabels(root),
  modes = ['rules', 'retrieval'],
  transport,
  model = CRITIC_MODEL,
} = {}) {
  const held = heldoutRows(rows);
  const vectors = await imageVectors(root, rows);
  const byMode = {};
  for (const mode of modes) {
    const results = new Map();
    for (const row of held.filter(r => r.image)) {
      results.set(
        row.id,
        await reviewImage({
          root,
          image: resolveImage(row, root),
          text: row.surface,
          id: row.id,
          mode,
          rows,
          vectors,
          model,
          ...(transport ? { transport } : {}),
        })
      );
    }
    byMode[mode] = agreement(held, results);
  }
  return { model, heldout: held.length, byMode };
}

async function cli(argv) {
  const [cmd, ...rest] = argv;
  const flag = name => {
    const i = rest.indexOf(`--${name}`);
    return i === -1 ? undefined : rest[i + 1];
  };
  const rows = readAllTasteLabels();
  const print = value =>
    process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
  if (cmd === 'status') {
    print(status(rows));
    return 0;
  }
  if (cmd === 'corrections') {
    const from = flag('from') ?? BASELINE_DATE;
    print(correctionsPerAsset(rows, { from, to: flag('to') ?? from }));
    return 0;
  }
  if (cmd === 'run') {
    const modes = (flag('modes') ?? 'rules,retrieval').split(',');
    const report = await runEval({ rows, modes });
    const today = new Date().toISOString().slice(0, 10);
    const retrieval = report.byMode.retrieval;
    report.exit = exitCheck({
      retrievalRate: retrieval?.rate ?? null,
      heldoutJudged: retrieval?.judged ?? 0,
      baseline: correctionsPerAsset(rows, { from: BASELINE_DATE }),
      window: correctionsPerAsset(rows, { from: flag('from') ?? today }),
    });
    // Reports name Tim's calls, so they are written beside the private ledger.
    const ledger = privateLedger();
    if (rest.includes('--write') && ledger) {
      const dir = join(dirname(ledger), 'eval');
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, `${today}.json`),
        `${JSON.stringify(report, null, 2)}\n`
      );
    }
    print(report);
    return report.exit.pass ? 0 : 1;
  }
  process.stderr.write(
    'usage: status | corrections --from <date> [--to <date>] | run [--modes a,b] [--write]\n'
  );
  return 2;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exitCode = await cli(process.argv.slice(2));

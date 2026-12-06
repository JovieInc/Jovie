#!/usr/bin/env node
/**
 * Design loop stage 1: score and rank (docs/design-system/DESIGN_LOOP.md).
 *
 * Turns one pen-still-diff receipt (production render vs locked Pen still)
 * into a ranked queue of surfaces, worst first, so the loop always works the
 * surface that hurts most. Deterministic and model-free: it runs on every
 * post-deploy certification (event driven, no new cron) at no model cost.
 *
 *   node scripts/design/design-loop-rank.mjs --receipt <receipt.json> \
 *     [--weights <weights.json>] [--out <queue.json>]
 *
 * Frame severity (0..1) = 0.7 x structure + 0.3 x layout, where structure is
 * 1 - SSIM and layout is the worst of the section-height, mockup and
 * text-block errors, each capped at 1. A passing frame scores 0. A surface
 * takes its worst frame. Score = round(100 x severity x weight), where weight
 * is the surface's funnel weight (stage 5 writes it from the one canonical
 * funnel source; absent, every surface weighs 1).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

export const DESIGN_LOOP_QUEUE_SCHEMA = 'jovie.design-loop-queue/v1';
export const STRUCTURE_WEIGHT = 0.7;
export const LAYOUT_WEIGHT = 0.3;

const clamp01 = n => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);
const round3 = n => Math.round(n * 1000) / 1000;

/** Severity of one receipt frame, 0 (matches) to 1 (unrecognisable). */
export function frameSeverity(frame) {
  if (frame?.verdict === 'pass') return 0;
  const j = frame?.judgment;
  // A failed frame with no comparison (hash mismatch, capture error) is
  // unmeasured, not clean: rank it at the top so it gets looked at.
  if (!j) return frame?.verdict === 'fail' ? 1 : 0;
  const structure = clamp01(1 - j.ssim);
  const layout = Math.max(
    clamp01(Math.abs(1 - (j.sectionHeightRatio ?? 1))),
    clamp01(j.mockupAspectError ?? 0),
    clamp01(j.mockupAreaError ?? 0),
    clamp01(j.textBlockYDelta ?? 0)
  );
  return round3(STRUCTURE_WEIGHT * structure + LAYOUT_WEIGHT * layout);
}

const surfaceOf = frame => String(frame.sectionId ?? '').split('/')[0];

/**
 * Rank every judged surface in a pen-still-diff receipt.
 * Frames still waiting on a capture are left out: they are unjudged.
 * @param {any} receipt pen-still-diff/v1 receipt
 * @param {{ weights?: Record<string, number>, sha?: string | null, runUrl?: string | null, at?: string }} [options]
 */
export function rankDesignQueue(receipt, options = {}) {
  const weights = options.weights ?? {};
  const triptychs = new Map(
    (receipt?.triptychs ?? []).map(t => [
      `${t.sectionId}|${t.mode}|${t.viewport}`,
      t.file,
    ])
  );
  /** @type {Map<string, any[]>} */
  const bySurface = new Map();
  for (const frame of receipt?.frames ?? []) {
    if (frame.verdict !== 'pass' && frame.verdict !== 'fail') continue;
    const surface = surfaceOf(frame);
    if (!surface) continue;
    const rows = bySurface.get(surface) ?? [];
    rows.push({
      sectionId: frame.sectionId,
      route: frame.route ?? null,
      viewport: frame.viewport ?? null,
      penNodeId: frame.penNodeId ?? null,
      verdict: frame.verdict,
      ssim: frame.judgment ? round3(frame.judgment.ssim) : null,
      severity: frameSeverity(frame),
      triptych:
        triptychs.get(`${frame.sectionId}|${frame.mode}|${frame.viewport}`) ??
        null,
    });
    bySurface.set(surface, rows);
  }
  const items = [...bySurface.entries()].map(([surface, frames]) => {
    frames.sort((a, b) => b.severity - a.severity);
    const severity = frames[0]?.severity ?? 0;
    const raw = weights[surface];
    const weight = Number.isFinite(raw) && raw >= 0 ? raw : 1;
    return {
      surface,
      score: Math.round(100 * severity * weight),
      severity,
      weight,
      state: severity > 0 ? 'drifting' : 'matching',
      frames,
      refs: `pnpm design:pen-refs --surface ${surface}`,
    };
  });
  items.sort((a, b) => b.score - a.score || a.surface.localeCompare(b.surface));
  return {
    schema: DESIGN_LOOP_QUEUE_SCHEMA,
    generatedAt: options.at ?? new Date().toISOString(),
    sha: options.sha ?? null,
    runUrl: options.runUrl ?? null,
    weightsSource: Object.keys(weights).length ? 'funnel' : 'uniform',
    items: items.map((item, i) => ({ rank: i + 1, ...item })),
    totalScore: items.reduce((sum, item) => sum + item.score, 0),
  };
}

/** Read a JSON file, or null when the path is unset, missing or unreadable. */
export function readJsonOrNull(path) {
  if (!path) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function main() {
  const { values } = parseArgs({
    options: {
      receipt: { type: 'string' },
      weights: { type: 'string' },
      out: { type: 'string' },
      sha: { type: 'string' },
    },
  });
  const receipt = readJsonOrNull(values.receipt);
  if (!receipt) {
    console.error(
      'design-loop-rank: --receipt <pen-still-diff receipt> is required'
    );
    process.exit(2);
  }
  const queue = rankDesignQueue(receipt, {
    weights: readJsonOrNull(values.weights)?.weights ?? {},
    sha: values.sha ?? null,
  });
  if (values.out)
    writeFileSync(values.out, `${JSON.stringify(queue, null, 2)}\n`);
  for (const item of queue.items) {
    console.log(
      `${String(item.rank).padStart(2)}. ${item.surface.padEnd(16)} ${String(item.score).padStart(3)}  ${item.state}`
    );
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();

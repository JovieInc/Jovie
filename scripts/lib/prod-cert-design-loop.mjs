/**
 * The Pen match loop issue filer (docs/design-system/PEN_MATCH_LOOP.md),
 * split out of scripts/prod-cert.mjs, which re-exports it.
 */
import { writeFileSync } from 'node:fs';
import {
  rankDesignQueue,
  readJsonOrNull,
} from '../design/design-loop-rank.mjs';
import {
  closeLinearIssueByFingerprint,
  upsertLinearIssueByTitleFingerprint,
} from './linear-issue-intake.mjs';
import { loadPenInputs } from './prod-cert-truth.mjs';

/** The one Pen-match loop issue (docs/design-system/PEN_MATCH_LOOP.md). */
export const DESIGN_FIX_FINGERPRINT = 'prod-looks';

/**
 * Drifting frames whose manifest entry says the design and the capture are
 * not a fair pair (`pairNote`), so matching production to them would be wrong.
 * @param {any} manifest
 * @param {string} surface
 * @param {any} penReceipt
 */
function unfairPairs(manifest, surface, penReceipt) {
  const active = (manifest?.frames ?? []).filter(
    f => f.status === 'active' && f.sectionId.startsWith(`${surface}/`)
  );
  const drifting = active.filter(
    f =>
      !(penReceipt?.frames ?? []).some(
        r => r.sectionId === f.sectionId && r.verdict === 'pass'
      )
  );
  const unfair = drifting.filter(f => f.pairNote);
  return {
    unfair,
    all: unfair.length > 0 && unfair.length === drifting.length,
  };
}

/**
 * The "does it look good" fix loop (DP-01): every surface whose production
 * render drifts from its locked Pen frame rides ONE owned loop issue,
 * upserted on every run with a drifting surface and closed by the first run
 * where every judged surface matches. It never changes certification or the
 * exit code; it follows a green ship up.
 *
 * Design loop stage 1 (docs/design-system/DESIGN_LOOP.md): the drifting
 * surfaces are ranked worst first by scripts/design/design-loop-rank.mjs from
 * the same pen-still-diff receipt, and the ranked queue is written to
 * PROD_CERT_DESIGN_QUEUE_OUT for the next stages. Without a receipt the order
 * and text are as before.
 * @param {any[]} receipts
 * @param {{ runUrl?: string | null, penReceipt?: any, manifest?: any, weights?: Record<string, number>, queueOut?: string | null, deps?: { upsert?: Function, close?: Function } }} [options]
 */
export async function fileDesignFixIssues(
  receipts,
  {
    runUrl,
    penReceipt = readJsonOrNull(process.env.PROD_CERT_PEN_DIFF_RECEIPT),
    weights = readJsonOrNull(process.env.PROD_CERT_DESIGN_WEIGHTS)?.weights ??
      {},
    queueOut = process.env.PROD_CERT_DESIGN_QUEUE_OUT ?? null,
    manifest,
    deps = {},
  } = {}
) {
  const upsert = deps.upsert ?? upsertLinearIssueByTitleFingerprint;
  const close = deps.close ?? closeLinearIssueByFingerprint;
  const judged = receipts.filter(
    r => r.looks?.status === 'failed' || r.looks?.status === 'passed'
  );
  if (judged.length === 0) return [];
  const sha = judged[0].sha;
  const queue = penReceipt
    ? rankDesignQueue(penReceipt, { weights, sha, runUrl: runUrl ?? null })
    : null;
  if (queue && queueOut) {
    try {
      writeFileSync(queueOut, `${JSON.stringify(queue, null, 2)}\n`);
    } catch (error) {
      console.error(`design-loop queue not written: ${error.message}`);
    }
  }
  const rankOf = new Map(
    (queue?.items ?? []).map(item => [item.surface, item])
  );
  const frames = manifest ?? (await loadPenInputs()).manifest;
  const notComparable = (frames?.frames ?? [])
    .filter(f => f.status === 'active' && f.comparable === false)
    .map(f => `- **${f.sectionId}** (${f.route}): ${f.pairNote}`);
  const drifting = judged
    .filter(r => r.looks.status === 'failed')
    .sort(
      (a, b) =>
        (rankOf.get(b.surface)?.score ?? -1) -
        (rankOf.get(a.surface)?.score ?? -1)
    );
  if (drifting.length === 0) {
    const result = await close({
      fingerprint: DESIGN_FIX_FINGERPRINT,
      labelKey: DESIGN_FIX_FINGERPRINT,
      comment: `Production matches Pen on every judged surface (${judged.map(r => r.surface).join(', ')}) on ${sha.slice(0, 8)}.${notComparable.length ? `\n\nNot compared, so not a match:\n${notComparable.join('\n')}` : ''}`,
      runId: process.env.GITHUB_RUN_ID,
    });
    return [
      {
        action: 'close',
        surfaces: judged.map(r => r.surface),
        ok: result.ok,
        reason: result.reason,
      },
    ];
  }
  const pairs = new Map(
    drifting.map(r => [r.surface, unfairPairs(frames, r.surface, penReceipt)])
  );
  const warnings = [
    ...new Set([
      ...[...pairs.values()].flatMap(({ unfair }) =>
        unfair.map(f => `- **${f.sectionId}** (${f.route}): ${f.pairNote}`)
      ),
      ...notComparable,
    ]),
  ];
  const rows = drifting.map(r => {
    const off = r.looks.checks.filter(c => c.status === 'failed');
    const item = rankOf.get(r.surface);
    const score = item ? ` (drift score ${item.score})` : '';
    return `- **${r.surface}**${score}: ${off.map(c => `\`${c.id}\` ${c.summary}`).join('; ')}. ${pairs.get(r.surface)?.all ? 'Do not change production yet.' : `References: \`pnpm design:pen-refs --surface ${r.surface}\``}`;
  });
  const matching = judged
    .filter(r => r.looks.status === 'passed')
    .map(r => r.surface);
  const result = await upsert({
    fingerprint: DESIGN_FIX_FINGERPRINT,
    labelKey: DESIGN_FIX_FINGERPRINT,
    title: `Production does not match Pen (${drifting.length} of ${judged.length} surfaces)`,
    description: `## Source
Production golden-path certification, "looks good" lens, served build \`${sha}\`.
${warnings.length ? `\n## Do not change production to match these yet\nThese comparisons are not reliable yet. Fix the pair or confirm the design first, then remove its \`pairNote\` in \`docs/pen-stills/golden-path/manifest.json\`.\n\n${warnings.join('\n')}\n` : ''}
## Drifting surfaces
${rows.join('\n')}
${matching.length ? `\nMatching: ${matching.join(', ')}.\n` : ''}
## Why it matters
Ship invariants-first (\`docs/design-system/INVARIANTS_TO_CODE.md\`). A green functional step ships; optional look parity runs after, without blocking deploys.

## The loop
When bindings exist, follow docs/design-system/PEN_MATCH_LOOP.md: \`pnpm design:pen-refs --require-lock\`, one surface per PR, \`pnpm design:pen-diff\` for parity fixes. Surfaces without a lock: track in Linear; do not block invariant-first code on Pen.

## Acceptance criteria or triage question
Every surface above matches its locked Pen frame. The next production certification run where every judged surface passes \`pen.matches-production\` closes this issue.

Run: ${runUrl ?? 'n/a'}`,
    priority: 2,
    reopenTerminal: true,
  });
  return [
    {
      action: 'upsert',
      surfaces: drifting.map(r => r.surface),
      ok: result.ok,
      reason: result.reason,
    },
  ];
}

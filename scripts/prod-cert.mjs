#!/usr/bin/env node
/**
 * Production golden-path certification run (JOV-9625).
 *
 *   node scripts/prod-cert.mjs [--origin https://jov.ie] [--steps steps.json]
 *     [--out receipts.json] [--post] [--file-issues]
 *     [--surfaces "chat checkout"] [--carry carry-plan.json]
 *
 * Reads the served build, probes every golden-path surface on production,
 * folds in the browser steps from the post-deploy Playwright run, writes one
 * SHA-bound receipt per surface, posts them to the Ovie certification ledger
 * (CRON_SECRET) and files or closes one owned Linear issue per failing
 * surface (deduped by fingerprint). Exit 1 unless every required case and
 * surface qualifies. Exit 3 (skipped-superseded) when
 * production no longer serves EXPECTED_COMMIT_SHA: nothing is certified,
 * posted or filed, and the workflow fails the step so it never reads green.
 *
 * JOV-14402: with --carry, only the plan's recertify steps run; every carried
 * step gets a carried receipt for the served SHA naming the run it came from.
 * --surfaces narrows the steps that run further.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import {
  fileBottleneckIssue,
  paidPathOrder,
  splitLine,
  verdictSplit,
} from './lib/cert-bottleneck.mjs';
import {
  closeLinearIssueByFingerprint,
  remediationTriggersEnabled,
  upsertLinearIssueByTitleFingerprint,
} from './lib/linear-issue-intake.mjs';
import {
  certificationVerdict,
  runProductionCertification,
  SURFACE_IDS,
} from './lib/prod-cert.mjs';
import {
  carriedReceipts,
  currentStandIns,
  inLaunchOrder,
  loadCarryPlan,
  parseSurfaceList,
  supersession,
  surfacesToCertify,
} from './lib/prod-cert-carry.mjs';
import { isCompleteCertificate } from './lib/prod-cert-evidence.mjs';
import { collectCertificationSteps } from './lib/prod-cert-preview-tracks.mjs';
import {
  confirmedCertificate,
  persistAndReadback,
} from './lib/prod-cert-readback.mjs';
import { formatConeScoreboardLine } from './lib/prod-cone-cases.mjs';

export function surfaceFingerprint(surface) {
  return `prod-cert-${surface}`;
}

/**
 * @param {any[]} receipts
 * @param {{ runUrl?: string, deps?: { upsert?: Function, close?: Function } }} [options]
 */
export async function fileSurfaceIssues(receipts, { runUrl, deps = {} } = {}) {
  const upsert = deps.upsert ?? upsertLinearIssueByTitleFingerprint;
  const close = deps.close ?? closeLinearIssueByFingerprint;
  const results = [];
  for (const receipt of receipts) {
    const fingerprint = surfaceFingerprint(receipt.surface);
    if (receipt.status === 'failed') {
      const failed = receipt.checks.filter(c => c.status === 'failed');
      const result = await upsert({
        fingerprint,
        labelKey: fingerprint,
        title: `Golden path broken on production: ${receipt.surface}`,
        description: `## Source
Production golden-path certification (JOV-9625), served build \`${receipt.sha}\`.

## Failed checks
${failed.map(c => `- \`${c.id}\`: ${c.summary}`).join('\n')}

## Why it matters
This surface is on the certified launch path. The receipt is bound to the exact deployed SHA.

## Acceptance criteria or triage question
The next production certification run passes every check for \`${receipt.surface}\`; this issue closes itself then.

Run: ${runUrl ?? 'n/a'}`,
        priority: 1,
        reopenTerminal: true,
      });
      results.push({
        surface: receipt.surface,
        action: 'upsert',
        ok: result.ok,
        reason: result.reason,
      });
    } else if (receipt.status === 'passed') {
      const result = await close({
        fingerprint,
        labelKey: fingerprint,
        comment: `Production golden path passed for ${receipt.surface} on ${receipt.sha.slice(0, 8)}.`,
        runId: process.env.GITHUB_RUN_ID,
      });
      results.push({
        surface: receipt.surface,
        action: 'close',
        ok: result.ok,
        reason: result.reason,
      });
    }
  }
  return results;
}

/** The one Pen-match loop issue (docs/design-system/PEN_MATCH_LOOP.md). */
export const DESIGN_FIX_FINGERPRINT = 'prod-looks';

/**
 * The "does it look good" fix loop (DP-01): every surface whose production
 * render drifts from its locked Pen frame rides ONE owned loop issue,
 * upserted on every run with a drifting surface and closed by the first run
 * where every judged surface matches. It never changes certification or the
 * exit code; it follows a green ship up.
 * @param {any[]} receipts
 * @param {{ runUrl?: string | null, deps?: { upsert?: Function, close?: Function } }} [options]
 */
export async function fileDesignFixIssues(
  receipts,
  { runUrl, deps = {} } = {}
) {
  const upsert = deps.upsert ?? upsertLinearIssueByTitleFingerprint;
  const close = deps.close ?? closeLinearIssueByFingerprint;
  const judged = receipts.filter(
    r => r.looks?.status === 'failed' || r.looks?.status === 'passed'
  );
  if (judged.length === 0) return [];
  const drifting = judged.filter(r => r.looks.status === 'failed');
  const sha = judged[0].sha;
  if (drifting.length === 0) {
    const result = await close({
      fingerprint: DESIGN_FIX_FINGERPRINT,
      labelKey: DESIGN_FIX_FINGERPRINT,
      comment: `Production matches Pen on every judged surface (${judged.map(r => r.surface).join(', ')}) on ${sha.slice(0, 8)}.`,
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
  const rows = drifting.map(r => {
    const off = r.looks.checks.filter(c => c.status === 'failed');
    return `- **${r.surface}**: ${off.map(c => `\`${c.id}\` ${c.summary}`).join('; ')}. References: \`pnpm design:pen-refs --surface ${r.surface}\``;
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

## Drifting surfaces
${rows.join('\n')}
${matching.length ? `\nMatching: ${matching.join(', ')}.\n` : ''}
## Why it matters
Pen is the master design (DESIGN.md). A green step ships; its look is fixed right after, without blocking deploys.

## The loop
Follow docs/design-system/PEN_MATCH_LOOP.md: load the locked frame with \`pnpm design:pen-refs\`, fix one surface per PR, prove the match with \`pnpm design:pen-diff\` before publishing, and never promote a change that lowers another surface's match. A surface with no locked frame goes to Tim as a lock request, not a code guess.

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

export const OVERALL_FINGERPRINT = 'prod-cert-overall';

/**
 * One owned Linear issue for the whole golden path (JOV-9822): open while any
 * surface is not green on the served SHA, closed when all eight are. Summer
 * picks it up from the Launch project; per-surface issues carry the detail.
 * @param {ReturnType<typeof certificationVerdict>} verdict
 * @param {{ runUrl?: string | null, deps?: { upsert?: Function, close?: Function }, scoreboard?: ReturnType<typeof import('./lib/prod-cone-cases.mjs').coneScoreboard> | null, ledgerReadback?: any }} [options]
 */
export async function fileOverallIssue(
  verdict,
  { runUrl, deps = {}, scoreboard = null, ledgerReadback = null } = {}
) {
  const upsert = deps.upsert ?? upsertLinearIssueByTitleFingerprint;
  const close = deps.close ?? closeLinearIssueByFingerprint;
  const sha = verdict.servedSha.slice(0, 8);
  if (
    isCompleteCertificate(verdict) &&
    confirmedCertificate(verdict, ledgerReadback)
  ) {
    return close({
      fingerprint: OVERALL_FINGERPRINT,
      labelKey: OVERALL_FINGERPRINT,
      comment: `All 31 required cases and 8 golden-path surfaces qualified for release ${sha}; each check retains its observed environment.`,
      runId: process.env.GITHUB_RUN_ID,
    });
  }
  // JOV-6920: the cone scoreboard's uncovered cases ride the overall issue so
  // the missing producers are visible in the same owned thread as the reds.
  const uncovered = (scoreboard?.cases ?? [])
    .filter(c => c.status === 'uncovered')
    .map(c => `- \`${c.id}\`: ${c.summary}`)
    .join('\n');
  return upsert({
    fingerprint: OVERALL_FINGERPRINT,
    labelKey: OVERALL_FINGERPRINT,
    title: 'Production golden path is not certified',
    description: `## Source
Production golden-path certification (JOV-9822), served build \`${verdict.servedSha}\`.

## Not green
${verdict.notGreen.map(n => `- \`${n.surface}\`: ${n.why}`).join('\n')}
${confirmedCertificate(verdict, ledgerReadback) ? '' : '- Persisted certificate readback is not confirmed; the overall issue remains open.'}
${(verdict.casesNotGreen ?? []).map(c => `- \`${c.id}\`: ${c.status} — ${c.summary}`).join('\n')}
${uncovered ? `\n## Uncovered JOV-6920 cone cases (fixed 31-case denominator; not run — no producer, never passed silently)\n${uncovered}\n` : ''}
## Why it matters
The recovery email gate, agent-marketplace readiness and launch certification all require every surface to pass, or carry a pass forward, on the current production SHA.

## Acceptance criteria or triage question
A release certification run qualifies all 31 required cases and all eight surfaces, retaining each check's actual environment and build; this issue closes itself then.

Run: ${runUrl ?? 'n/a'}`,
    priority: 1,
    reopenTerminal: true,
  });
}

/**
 * Load the browser-steps JSON produced by the auth-smoke Playwright run.
 * A missing or empty file is legitimate (the smoke run was skipped or
 * produced no steps) and yields []; a file that EXISTS but is unreadable is
 * a producer failure — throwing (JOV-9854) instead of silently certifying
 * every browser surface as blocked with zero steps on disk.
 * @param {string | undefined} path
 * @returns {any[]}
 */
export function loadCertSteps(path) {
  if (!path) return [];
  let raw;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  if (!raw.trim()) return [];
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(
      `cert steps file ${path} exists but is not valid JSON (${error instanceof Error ? error.message : String(error)}); refusing to certify with silently-dropped browser evidence`
    );
  }
  if (!Array.isArray(parsed)) {
    throw new Error(
      `cert steps file ${path} must contain a JSON array of steps`
    );
  }
  return parsed;
}

// Evidence-only receipt fields (JOV-9625): verdict-neutral extras that a
// ledger predating the field rejects under its strict zod schema. Stripping
// them on a schema-skew repost never changes a surface verdict, and the full
// receipts (readback included) stay in the --out file.
export const EVIDENCE_ONLY_RECEIPT_KEYS = Object.freeze([
  'adminInventoryReadback',
  'looks',
]);

export function stripEvidenceOnlyKeys(
  receipts,
  keys = EVIDENCE_ONLY_RECEIPT_KEYS
) {
  return receipts.map(receipt => {
    const copy = { ...receipt };
    for (const key of keys) delete copy[key];
    return copy;
  });
}

export async function postReceipts(receipts, origin) {
  const secret = process.env.CRON_SECRET;
  if (!secret) throw new Error('CRON_SECRET is not set; cannot post receipts');
  const send = async body => {
    const response = await fetch(
      new URL('/api/internal/ovie/golden-path-evidence', origin),
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${secret}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ receipts: body }),
      }
    );
    const text = await response.text();
    return { ok: response.ok, status: response.status, text };
  };
  let result = await send(receipts);
  // Deploy skew (JOV-9822 producer vs a frozen promotion): the served build's
  // ledger schema can predate an evidence-only field, which its strict schema
  // rejects. Repost once without that field — verdict-bearing receipts are
  // byte-identical, and the readback stays in the receipts file for the run
  // log. Anything else still fails loudly with the original body.
  if (
    !result.ok &&
    result.status === 400 &&
    result.text.includes('invalid_receipts') &&
    EVIDENCE_ONLY_RECEIPT_KEYS.some(key => result.text.includes(key))
  ) {
    console.error(
      `ledger on the served build predates evidence-only receipt keys (${EVIDENCE_ONLY_RECEIPT_KEYS.join(', ')}); reposting without them — surface verdicts unchanged, the field stays in the receipts file`
    );
    result = await send(stripEvidenceOnlyKeys(receipts));
  }
  if (!result.ok)
    throw new Error(
      `ledger POST HTTP ${result.status}: ${result.text.slice(0, 300)}`
    );
  return JSON.parse(result.text);
}

async function main() {
  const { values } = parseArgs({
    options: {
      origin: { type: 'string', default: 'https://jov.ie' },
      steps: { type: 'string' },
      'preview-paid-steps': { type: 'string' },
      'preview-controls-steps': { type: 'string' },
      out: { type: 'string', default: 'prod-cert-receipts.json' },
      post: { type: 'boolean', default: false },
      'file-issues': { type: 'boolean', default: false },
      surfaces: { type: 'string' },
      carry: { type: 'string' },
    },
  });
  const runUrl = process.env.GITHUB_RUN_ID
    ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
    : null;
  const steps = collectCertificationSteps({
    production: loadCertSteps(values.steps),
    paid: loadCertSteps(values['preview-paid-steps']),
    controls: loadCertSteps(values['preview-controls-steps']),
  });
  const plan = loadCarryPlan(values.carry);
  if (values.carry && !plan)
    console.error(
      'carry plan unreadable or malformed; certifying every requested step'
    );
  const surfaces = surfacesToCertify(plan, parseSurfaceList(values.surfaces));
  const { served, receipts: certified } = await runProductionCertification({
    origin: values.origin,
    steps,
    authStatus: process.env.AUTH_SMOKE_STATUS || 'unknown',
    previewJobStatus: process.env.PROD_CERT_PREVIEW_JOB_STATUS || 'unknown',
    expectedSha: process.env.EXPECTED_COMMIT_SHA || null,
    profileHandle: process.env.PROD_CERT_PROFILE_HANDLE || 'tim',
    runUrl,
    producerSourceSha:
      process.env.PROD_CERT_HARNESS_SHA || process.env.GITHUB_SHA || null,
    // JOV-6920: the runner always certifies the full cone registry.
    coneCases: true,
    surfaces,
  });
  const superseded = supersession(process.env.EXPECTED_COMMIT_SHA, served);
  if (superseded) {
    writeFileSync(
      values.out,
      `${JSON.stringify({ servedSha: served.sha, superseded, receipts: [] }, null, 2)}\n`
    );
    console.log(
      `skipped-superseded: production serves ${superseded.servedSha.slice(0, 8)}, this run was resolved for ${superseded.expectedSha.slice(0, 8)}; nothing certified, posted or filed`
    );
    process.exit(3);
  }
  const receipts = inLaunchOrder([
    ...certified,
    ...carriedReceipts(plan, { served, runUrl }),
  ]);
  // JOV-6920 fixed-denominator cone scoreboard (31 cases; uncovered is
  // reported, never passed).
  // Current and carried proof participates in the same scoreboard and verdict.
  const judged = inLaunchOrder([...receipts, ...currentStandIns(plan, served)]);
  const verdict = certificationVerdict(judged, { servedSha: served.sha });
  const coneScoreboard = verdict.scoreboard;
  let ledgerReadback = null;
  let persistenceError = null;
  if (values.post) {
    try {
      const result = await persistAndReadback({
        receipts,
        judged,
        verdict,
        origin: values.origin,
        post: postReceipts,
      });
      ledgerReadback = result.readback;
      console.log(JSON.stringify(result.posted));
    } catch (error) {
      persistenceError = error;
      ledgerReadback = {
        status: 'failed',
        detail: String(error?.message ?? error),
      };
    }
  }
  writeFileSync(
    values.out,
    `${JSON.stringify(
      {
        servedSha: served.sha,
        certificate: verdict,
        coneScoreboard,
        receipts,
        ledgerReadback,
      },
      null,
      2
    )}\n`
  );
  console.log(formatConeScoreboardLine(coneScoreboard));
  for (const r of receipts) {
    console.log(
      `${r.status.padEnd(7)} ${r.surface.padEnd(15)} ${r.sha.slice(0, 8)}  ${
        r.blocker ??
        (
          r.carriedFrom ? `carried from ${r.carriedFrom.sha.slice(0, 8)}` : null
        ) ??
        r.checks
          .filter(c => c.status === 'failed')
          .map(c => c.id)
          .join(',')
      }`
    );
  }
  console.log(
    verdict.certified
      ? `certified: all 31 cases and eight surfaces qualified for ${served.sha}`
      : `not certified on ${served.sha}: ${verdict.notGreen.map(n => `${n.surface} (${n.why})`).join(', ')}`
  );
  console.log(splitLine(verdictSplit(judged, SURFACE_IDS)));
  if (values['file-issues'] && remediationTriggersEnabled()) {
    console.log(JSON.stringify(await fileSurfaceIssues(receipts, { runUrl })));
    console.log(
      JSON.stringify(await fileDesignFixIssues(receipts, { runUrl }))
    );
    console.log(
      JSON.stringify(
        await fileOverallIssue(verdict, {
          runUrl,
          scoreboard: coneScoreboard,
          ledgerReadback,
        })
      )
    );
    // The one issue the fleet admits first: the topmost surface not green.
    console.log(
      JSON.stringify(
        await fileBottleneckIssue(judged, {
          servedSha: served.sha,
          surfaceOrder: paidPathOrder(SURFACE_IDS),
          runUrl,
        })
      )
    );
  }
  if (persistenceError) throw persistenceError;
  process.exitCode = certificationExitCode(verdict);
}

/** Missing, blocked and uncovered proof can never yield a green job. */
export function certificationExitCode(verdict) {
  return isCompleteCertificate(verdict) ? 0 : 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(2);
  });
}

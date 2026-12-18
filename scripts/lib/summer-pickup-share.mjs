/** Summer human-free pickup share owner (JOV-16952). Cohort helpers in summer-pickup-cohort.mjs. */

import {
  buildShippingSloScoreboard,
  DEFAULT_SCOREBOARD_STALE_AFTER_MS,
  evaluateScoreboardCheck,
} from './scoreboard-status.mjs';
import {
  buildProvenShippedCohort,
  checkSourceCompleteness,
  extractProof,
  parseMs,
} from './summer-pickup-cohort.mjs';

export {
  buildProvenShippedCohort,
  canonicalPrKey,
} from './summer-pickup-cohort.mjs';

export const SUMMER_PICKUP_SHARE_SCHEMA = 'jovie-summer-pickup-share/v1';
const DAY_MS = 86_400_000;

/**
 * Compute Summer human-free pickup share over a single shared proven PR cohort.
 */
export function summarizeSummerPickupShare({
  mergedPrs = [],
  releaseGenerations = [],
  pickupEvents = [],
  stageSources = {},
  feedMeta = null,
  defaultRepo = 'JovieInc/Jovie',
  nowMs = Date.now(),
  windowDays = 7,
  staleAfterMs = DEFAULT_SCOREBOARD_STALE_AFTER_MS,
  minShareTarget = null,
} = {}) {
  const sinceMs = nowMs - windowDays * DAY_MS;
  const sourceHealth = checkSourceCompleteness({
    stageSources,
    feedMeta,
    nowMs,
    staleAfterMs,
  });

  const { provenByPr, unprovenProductionCount, duplicatePrRows } =
    buildProvenShippedCohort({
      mergedPrs,
      releaseGenerations,
      defaultRepo,
      sinceMs,
      nowMs,
    });

  // Group pickup events by canonical PR identity so multiple WorkOrder episodes
  // for one shipped PR collapse into one PR record (never 2/1).
  const byPr = new Map();
  const orphanPickupPrs = new Set();
  const invalidPickupRows = [];

  for (const ev of pickupEvents ?? []) {
    if (!ev || ev.entityType !== 'summer-pickup') continue;
    const proof = extractProof(ev);
    if (!proof.prKey) {
      invalidPickupRows.push('missing_canonical_pr_identity');
      continue;
    }
    if (!provenByPr.has(proof.prKey)) {
      orphanPickupPrs.add(proof.prKey);
      continue;
    }
    let rec = byPr.get(proof.prKey);
    if (!rec) {
      rec = {
        prKey: proof.prKey,
        episodes: new Set(),
        admitted: false,
        workerAccepted: false,
        adoptedPrReceipt: false,
        served: false,
        servedUsedBlobTimestamp: false,
        epochMismatch: false,
        lineageMatches: false,
        lineageMismatch: false,
        humanGated: false,
        humanGateExplicitClear: false,
      };
      byPr.set(proof.prKey, rec);
    }
    if (proof.episodeId) rec.episodes.add(proof.episodeId);
    if (proof.epochMatch === false) rec.epochMismatch = true;
    if (
      proof.humanGated === true ||
      (typeof proof.humanGate === 'string' &&
        proof.humanGate !== 'none' &&
        proof.humanGate !== 'clear') ||
      ev.outcome === 'abandoned'
    ) {
      rec.humanGated = true;
    } else if (
      proof.humanGated === false ||
      proof.humanGate === 'none' ||
      proof.humanGate === 'clear'
    ) {
      rec.humanGateExplicitClear = true;
    }

    if (ev.stage === 'admitted' && proof.sourceReceipt) {
      rec.admitted = true;
    }
    if (
      (ev.stage === 'worker-accepted' &&
        ev.outcome !== 'failed' &&
        proof.sourceReceipt) ||
      (proof.workerAcceptedAt &&
        Number.isFinite(parseMs(proof.workerAcceptedAt)))
    ) {
      rec.workerAccepted = true;
    }
    if (
      typeof proof.adoptedPrReceipt === 'string' &&
      proof.adoptedPrReceipt.trim()
    ) {
      rec.adoptedPrReceipt = true;
    }

    if (ev.stage === 'served') {
      if (proof.timestampSource === 'blob_uploaded_at') {
        rec.servedUsedBlobTimestamp = true;
        continue;
      }
      const cohortPr = provenByPr.get(proof.prKey);
      const mergeMatches =
        Boolean(proof.mergeSha) && proof.mergeSha === cohortPr.mergeSha;
      const prodMatches =
        Boolean(proof.prodSha) && proof.prodSha === cohortPr.prodSha;
      const headMatches =
        !cohortPr.headSha ||
        !proof.headSha ||
        proof.headSha === cohortPr.headSha;
      if (mergeMatches && prodMatches && headMatches) {
        if (ev.outcome === 'completed') rec.served = true;
        rec.lineageMatches = true;
      } else {
        rec.lineageMismatch = true;
      }
    }
  }

  const humanFreePrs = [];
  const humanGatedPrs = [];
  const rejectedClaims = [];

  for (const rec of byPr.values()) {
    if (rec.humanGated) {
      humanGatedPrs.push(rec.prKey);
      continue;
    }
    const reasons = [];
    if (!rec.admitted) reasons.push('missing_admitted_receipt');
    if (!rec.workerAccepted && !rec.adoptedPrReceipt)
      reasons.push('missing_worker_ack');
    if (rec.epochMismatch) reasons.push('stale_epoch_worker_ack');
    if (rec.servedUsedBlobTimestamp)
      reasons.push('blob_timestamp_not_served_proof');
    if (!rec.served || !rec.lineageMatches || rec.lineageMismatch)
      reasons.push('sha_lineage_unproven');
    if (!rec.humanGateExplicitClear) reasons.push('missing_human_gate_facts');

    if (reasons.length === 0) {
      humanFreePrs.push(rec.prKey);
    } else {
      rejectedClaims.push({ prKey: rec.prKey, reasons });
    }
  }

  const provenShippedCount = provenByPr.size;
  const humanFreeCount = humanFreePrs.length;
  const reasons = [...sourceHealth.reasons];
  if (invalidPickupRows.length > 0) {
    reasons.push(
      `${invalidPickupRows.length} summer-pickup row(s) missing canonical PR identity`
    );
  }

  // Only emit a real share when sources are fresh AND complete AND denominator > 0.
  const canComputeShare =
    sourceHealth.complete && !sourceHealth.stale && provenShippedCount > 0;
  const share = canComputeShare ? humanFreeCount / provenShippedCount : null;

  const passed =
    share === null
      ? null
      : minShareTarget == null
        ? true
        : share >= minShareTarget;

  const scoreboard = evaluateScoreboardCheck({
    key: 'summer_pickup_share',
    fresh: !sourceHealth.stale,
    stale: sourceHealth.stale,
    complete: sourceHealth.complete,
    sampleCount: provenShippedCount,
    minSamples: 1,
    passed,
    reasons:
      passed === false
        ? [
            `Summer human-free pickup share ${(share * 100).toFixed(1)}% below target ${(minShareTarget * 100).toFixed(1)}%`,
          ]
        : reasons,
  });

  return {
    schema: SUMMER_PICKUP_SHARE_SCHEMA,
    windowDays,
    share,
    humanFreeCount: canComputeShare ? humanFreeCount : null,
    provenShippedCount: sourceHealth.complete ? provenShippedCount : null,
    humanGatedCount: sourceHealth.complete ? humanGatedPrs.length : null,
    unprovenProductionCount,
    duplicatePrRows,
    orphanPickupPrs: [...orphanPickupPrs].sort(),
    rejectedClaims,
    status: scoreboard.status,
    reprioritizeTeam: scoreboard.reprioritizeTeam,
    action: scoreboard.action,
    reasons: scoreboard.reasons,
    scoreboard,
  };
}

/**
 * Convenience adapter for `scripts/shipping-slo-report.mjs` (`buildReport`):
 * joins `mergedPrs` with exact controller/verification generations and the
 * `summer-stage-feed` events without ever falling back to timestamp-only proof.
 */
export function summarizeSummerPickupFromRaw(raw, mergedPrs, nowMs) {
  const generations = [];
  for (const run of raw?.stages?.controllers?.production ?? []) {
    const jobs = run?.jobs ?? [];
    const verified = jobs.find(
      j =>
        String(j?.conclusion ?? '').toLowerCase() === 'success' &&
        j?.name === 'Production Verified'
    );
    const promote = jobs.find(
      j =>
        String(j?.conclusion ?? '').toLowerCase() === 'success' &&
        /Promote to Production$/.test(j?.name ?? '')
    );
    if (!verified && !promote) continue;
    generations.push({
      sha: run.headSha,
      verifiedAt: verified?.completedAt ?? null,
      deployedAt: promote?.completedAt ?? null,
      containsShas: run.containsShas ?? null,
    });
  }
  for (const v of raw?.productionVerifications ?? []) {
    if (v?.sha && v?.verifiedAt)
      generations.push({ sha: v.sha, verifiedAt: v.verifiedAt });
  }
  const pickupEvents = (
    raw?.stages?.feeds?.['summer-stage-feed']?.events ?? []
  ).filter(e => e?.entityType === 'summer-pickup');
  return summarizeSummerPickupShare({
    mergedPrs,
    releaseGenerations: generations,
    pickupEvents,
    stageSources: raw?.stages?.sources ?? {},
    feedMeta: raw?.stages?.feeds?.['summer-stage-feed']?.meta ?? null,
    nowMs,
  });
}

/** Wire Summer pickup share + scoreboard onto the Shipping SLO gist block. */
export function wireSummerPickupIntoShippingSlo({
  raw,
  mergedPrs,
  metrics,
  gistSlo,
  evaluation,
  gateTiming,
  nowMs,
}) {
  const summerPickupShare = summarizeSummerPickupFromRaw(raw, mergedPrs, nowMs);
  metrics.summerPickupShare = summerPickupShare;
  gistSlo.summerPickupShare = summerPickupShare;
  gistSlo.scoreboard = buildShippingSloScoreboard({
    evaluation,
    summerPickupShare,
    ciGateTiming: gateTiming,
  });
}

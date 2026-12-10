/**
 * Proven shipped PR cohort + feed completeness helpers for summer-pickup share.
 */

import { evaluateFreshness } from './scoreboard-status.mjs';

const CANONICAL_PR_RE = /^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)#([1-9]\d*)$/;

export const parseMs = value => {
  if (typeof value === 'number')
    return Number.isFinite(value) ? value : Number.NaN;
  if (typeof value === 'string' && value.trim()) return Date.parse(value);
  return Number.NaN;
};

const normSha = value => {
  const s = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return /^[0-9a-f]{7,40}$/.test(s) ? s : null;
};

export function canonicalPrKey(pr, defaultRepo = 'JovieInc/Jovie') {
  if (typeof pr === 'string') {
    const trimmed = pr.trim();
    return CANONICAL_PR_RE.test(trimmed) ? trimmed : null;
  }
  if (!pr || typeof pr !== 'object') return null;
  if (typeof pr.prKey === 'string' && CANONICAL_PR_RE.test(pr.prKey.trim())) {
    return pr.prKey.trim();
  }
  if (
    typeof pr.entityId === 'string' &&
    CANONICAL_PR_RE.test(pr.entityId.trim())
  ) {
    return pr.entityId.trim();
  }
  const repo =
    typeof pr.repository === 'string' && pr.repository.includes('/')
      ? pr.repository.trim()
      : defaultRepo;
  const num = Number(pr.prNumber ?? pr.number);
  if (!Number.isSafeInteger(num) || num <= 0) return null;
  const key = `${repo}#${num}`;
  return CANONICAL_PR_RE.test(key) ? key : null;
}

function generationContainsMergeSha(generation, mergeSha) {
  if (!generation || !mergeSha) return false;
  const genSha = normSha(
    generation.sha ?? generation.prodSha ?? generation.headSha
  );
  if (genSha && genSha === mergeSha) return true;
  if (Array.isArray(generation.containsShas)) {
    return generation.containsShas.some(sha => normSha(sha) === mergeSha);
  }
  return false;
}

export function buildProvenShippedCohort({
  mergedPrs = [],
  releaseGenerations = [],
  defaultRepo = 'JovieInc/Jovie',
  sinceMs,
  nowMs,
}) {
  const provenByPr = new Map();
  let unprovenProductionCount = 0;
  let duplicatePrRows = 0;

  const validGens = (releaseGenerations ?? [])
    .filter(g => {
      if (!g || g.timestampSource === 'blob_uploaded_at') return false;
      const servedAtMs = parseMs(g.verifiedAt ?? g.deployedAt);
      return (
        Number.isFinite(servedAtMs) && normSha(g.sha ?? g.prodSha ?? g.headSha)
      );
    })
    .sort(
      (a, b) =>
        parseMs(a.verifiedAt ?? a.deployedAt) -
        parseMs(b.verifiedAt ?? b.deployedAt)
    );

  for (const pr of mergedPrs ?? []) {
    const prKey = canonicalPrKey(pr, defaultRepo);
    if (!prKey) continue;
    const mergedAtMs = parseMs(pr.mergedAt);
    if (!Number.isFinite(mergedAtMs)) continue;
    const mergeSha = normSha(
      pr.mergeCommitSha ?? pr.mergeCommit?.oid ?? pr.merge_commit_sha
    );
    const headSha = normSha(pr.headRefOid ?? pr.headSha);
    if (!mergeSha) {
      if (mergedAtMs >= sinceMs && mergedAtMs <= nowMs)
        unprovenProductionCount += 1;
      continue;
    }

    let servedAtMs = Number.NaN;
    let prodSha = null;

    if (
      pr.productionVerifiedAt &&
      pr.productionVerifiedTimestampSource !== 'blob_uploaded_at'
    ) {
      const at = parseMs(pr.productionVerifiedAt);
      const explicitProdSha = normSha(
        pr.servedGenerationSha ?? pr.prodSha ?? mergeSha
      );
      if (Number.isFinite(at) && at >= mergedAtMs && explicitProdSha) {
        servedAtMs = at;
        prodSha = explicitProdSha;
      }
    }

    if (!Number.isFinite(servedAtMs)) {
      const matchedGen = validGens.find(g => {
        const at = parseMs(g.verifiedAt ?? g.deployedAt);
        return at >= mergedAtMs && generationContainsMergeSha(g, mergeSha);
      });
      if (matchedGen) {
        servedAtMs = parseMs(matchedGen.verifiedAt ?? matchedGen.deployedAt);
        prodSha = normSha(
          matchedGen.sha ?? matchedGen.prodSha ?? matchedGen.headSha
        );
      }
    }

    if (!Number.isFinite(servedAtMs)) {
      if (mergedAtMs >= sinceMs && mergedAtMs <= nowMs)
        unprovenProductionCount += 1;
      continue;
    }

    if (servedAtMs < sinceMs || servedAtMs > nowMs) continue;

    if (provenByPr.has(prKey)) {
      duplicatePrRows += 1;
      continue;
    }
    provenByPr.set(prKey, {
      prKey,
      mergeSha,
      headSha,
      prodSha,
      mergedAt: new Date(mergedAtMs).toISOString(),
      servedAt: new Date(servedAtMs).toISOString(),
      servedAtMs,
    });
  }

  return { provenByPr, unprovenProductionCount, duplicatePrRows };
}

export function extractProof(event) {
  const meta =
    event?.proof && typeof event.proof === 'object'
      ? event.proof
      : event?.metadata && typeof event.metadata === 'object'
        ? event.metadata
        : event;
  return {
    prKey: canonicalPrKey(meta) ?? canonicalPrKey(event),
    episodeId:
      meta?.workOrderKey ??
      meta?.episodeId ??
      (typeof event?.entityId === 'string' && event.entityId.includes('@')
        ? event.entityId
        : null),
    headSha: normSha(meta?.headSha),
    mergeSha: normSha(meta?.mergeSha ?? meta?.mergeCommitSha),
    prodSha: normSha(meta?.prodSha ?? meta?.servedGenerationSha),
    workerAcceptedAt: meta?.workerAcceptedAt ?? null,
    adoptedPrReceipt: meta?.adoptedPrReceipt ?? null,
    epochMatch: meta?.epochMatch,
    humanGate: meta?.humanGate ?? null,
    humanGated: meta?.humanGated,
    timestampSource: meta?.timestampSource ?? null,
    sourceReceipt: event?.sourceReceipt ?? null,
  };
}

export function checkSourceCompleteness({
  stageSources,
  feedMeta,
  nowMs,
  staleAfterMs,
}) {
  const reasons = [];
  let complete = true;
  let stale = false;

  const feedSource = stageSources?.['summer-stage-feed'] ?? null;
  if (!feedSource || feedSource.ok === false) {
    complete = false;
    reasons.push(
      `summer-stage-feed unavailable: ${feedSource?.error ?? 'not collected'}`
    );
  } else {
    if (feedSource.partial) {
      complete = false;
      reasons.push(
        `summer-stage-feed partial: ${
          typeof feedSource.partial === 'string'
            ? feedSource.partial
            : JSON.stringify(feedSource.partial)
        }`
      );
    }
    if ((feedSource.rejected ?? 0) > 0) {
      complete = false;
      reasons.push(
        `summer-stage-feed rejected ${feedSource.rejected} invalid stage row(s)`
      );
    }
    if (feedSource.complete === false || (feedSource.readErrors ?? 0) > 0) {
      complete = false;
      reasons.push(
        `summer-stage-feed incomplete (${feedSource.readErrors ?? 'unknown'} read error(s))`
      );
    }
  }

  for (const id of ['github-pr', 'github-controller']) {
    const src = stageSources?.[id];
    if (!src) continue;
    if (src.ok === false) {
      complete = false;
      reasons.push(`${id} unavailable: ${src.error ?? 'collection failed'}`);
    } else if (src.partial) {
      complete = false;
      reasons.push(`${id} partial`);
    }
  }

  if (feedMeta) {
    if (feedMeta.complete === false) {
      complete = false;
      reasons.push(
        feedMeta.incompleteReason ?? 'summer-pickup feed marked incomplete'
      );
    }
    if ((feedMeta.readErrors ?? 0) > 0) {
      complete = false;
      reasons.push(
        `summer-pickup feed had ${feedMeta.readErrors} WorkOrder read error(s)`
      );
    }
    if (feedMeta.observedAt != null) {
      const freshness = evaluateFreshness(feedMeta.observedAt, {
        nowMs,
        staleAfterMs,
      });
      if (!freshness.fresh) {
        stale = freshness.stale;
        if (freshness.missing) {
          complete = false;
          reasons.push('summer-pickup feed observation timestamp missing');
        } else {
          reasons.push('summer-pickup feed observation is stale');
        }
      }
    }
  }

  return { complete, stale, fresh: !stale && complete, reasons };
}

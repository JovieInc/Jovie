import { hasParkMarker } from '../lib/auto-ready-provenance.mjs';
import {
  evaluateCrossFamilyLaneAdmission,
  parseCapyReviewModel,
} from '../lib/cross-family-lane-admission.mjs';
import { buildFactoryFailure } from '../lib/factory-failure-event.mjs';
import {
  GREENISH_MERGE_STATES,
  requiredChecksSettledGreen,
} from '../summer/pr-no-stall.mjs';

export const SCHEMA = 'jovie.empty-queue-investigator/v1';

export const SHIPPING_REPOS = Object.freeze([
  'JovieInc/Jovie',
  'JovieInc/summer-config',
  'JovieInc/ci',
  'JovieInc/LogYourBody',
]);

export const ROOT_CAUSES = Object.freeze([
  'review-metadata-hold',
  'parked-green-draft',
  'queue-freeze-or-hold',
  'dirty-or-conflict',
  'zero-ready-supply',
  'runner-or-ci-degraded',
]);

const REVIEW_HOLD_REASONS = new Set([
  'capy-review-model-missing',
  'no-valid-cross-family-review',
  'cross-family-review-in-flight',
  'capy-review-has-findings',
  'capy-unresolved-review-thread',
  'request-changes-newer-than-approval',
  'missing-or-invalid-head-sha',
]);

const BLOCKING_LABELS = new Set([
  'hold',
  'gated',
  'incident',
  'queue-deferred',
  'lane-fix-red',
  'queue-poison',
]);

export function labelSet(labels) {
  return new Set(
    (labels ?? [])
      .map(name => String(name).trim().toLowerCase())
      .filter(Boolean)
  );
}

export function prLabelNames(pr) {
  if (Array.isArray(pr.labelNames)) return pr.labelNames;
  if (Array.isArray(pr.labels)) {
    return pr.labels.map(label => label?.name ?? label);
  }
  if (Array.isArray(pr.labels?.nodes)) {
    return pr.labels.nodes.map(label => label?.name ?? label);
  }
  return [];
}

export function prReviewsForAdmission(pr) {
  return (pr.reviews ?? []).map(review => ({
    state: review?.state ?? review?.nodes?.state,
    commit_id: review?.commit?.oid ?? review?.commit_id,
    submitted_at: review?.submittedAt ?? review?.submitted_at,
    user: { login: review?.author?.login ?? review?.user?.login },
    body: review?.body ?? '',
  }));
}

export function reviewMetadataHold(pr) {
  if (pr.isDraft) return null;
  const mergeState = String(pr.mergeStateStatus ?? '').toUpperCase();
  if (!GREENISH_MERGE_STATES.has(mergeState)) return null;
  if (!requiredChecksSettledGreen(pr)) return null;
  const labels = labelSet(prLabelNames(pr));
  if ([...labels].some(name => BLOCKING_LABELS.has(name))) return null;
  const headSha = String(pr.headRefOid ?? pr.headSha ?? '').toLowerCase();
  const verdict = evaluateCrossFamilyLaneAdmission({
    pr: {
      headRefName: pr.headRefName,
      body: pr.body,
      authorLogin: pr.author?.login ?? pr.authorLogin,
    },
    headSha,
    reviews: prReviewsForAdmission(pr),
    comments: (pr.comments ?? []).map(c => ({
      body: c?.body ?? '',
      authorLogin: c?.author?.login ?? c?.authorLogin ?? '',
      createdAt: c?.createdAt ?? '',
    })),
  });
  if (verdict.allowed) return null;
  if (!REVIEW_HOLD_REASONS.has(verdict.reason)) return null;
  const model = (pr.reviews ?? [])
    .flatMap(r => [parseCapyReviewModel(r?.body ?? '')])
    .find(Boolean);
  return {
    number: pr.number,
    headSha,
    reason: verdict.reason,
    model: model ?? null,
  };
}

export function parkedGreenDraft(pr) {
  if (!pr.isDraft) return null;
  if (!hasParkMarker(pr.body)) return null;
  if (!requiredChecksSettledGreen(pr)) return null;
  const mergeState = String(pr.mergeStateStatus ?? '').toUpperCase();
  if (!GREENISH_MERGE_STATES.has(mergeState) && mergeState !== 'BLOCKED') {
    return null;
  }
  return {
    number: pr.number,
    headSha: String(pr.headRefOid ?? pr.headSha ?? '').toLowerCase(),
  };
}

export function dirtyPr(pr) {
  if (pr.isDraft) return null;
  const mergeState = String(pr.mergeStateStatus ?? '').toUpperCase();
  if (mergeState === 'DIRTY' || mergeState === 'BEHIND') {
    return {
      number: pr.number,
      headSha: String(pr.headRefOid ?? pr.headSha ?? '').toLowerCase(),
      mergeStateStatus: mergeState,
    };
  }
  return null;
}

export function cleanUnqueuedReady(pr) {
  if (pr.isDraft) return null;
  const mergeState = String(pr.mergeStateStatus ?? '').toUpperCase();
  if (!GREENISH_MERGE_STATES.has(mergeState)) return null;
  if (!requiredChecksSettledGreen(pr)) return null;
  const labels = labelSet(prLabelNames(pr));
  if ([...labels].some(name => BLOCKING_LABELS.has(name))) return null;
  if (reviewMetadataHold(pr)) return null;
  if (pr.isInMergeQueue) return null;
  return {
    number: pr.number,
    headSha: String(pr.headRefOid ?? pr.headSha ?? '').toLowerCase(),
  };
}

export function shippingDemand(snapshot) {
  return (snapshot.openPrs ?? []).length > 0;
}

export function topUnblockAction(rootCause, evidence) {
  const first = (rows, field = 'number') =>
    rows?.[0]?.[field] != null ? `#${rows[0][field]}` : 'see evidence';
  switch (rootCause) {
    case 'review-metadata-hold':
      return `Request exact-head Capy cross-family review on ${first(evidence.reviewHolds)} (reason ${evidence.reviewHolds?.[0]?.reason ?? 'review-metadata'}).`;
    case 'parked-green-draft':
      return `Unpark or run auto-ready on green draft ${first(evidence.parkedDrafts)} (${evidence.parkedDrafts?.[0]?.headSha?.slice(0, 7) ?? 'head'}).`;
    case 'queue-freeze-or-hold':
      if (evidence.queueFreeze === '1') {
        return 'Clear repo variable QUEUE_FREEZE=0 then rerun merge-queue-green-enroll reconcile.';
      }
      return `Remove blocking hold labels on ${first(evidence.heldPrs)} or dequeue lane-fix-red after a new green head.`;
    case 'dirty-or-conflict':
      return `Restack or resolve merge conflicts on ${first(evidence.dirtyPrs)} (${evidence.dirtyPrs?.[0]?.mergeStateStatus ?? 'DIRTY'}).`;
    case 'zero-ready-supply':
      return 'Dispatch merge-queue-green-enroll roster sweep and unblock Capy review credits so ready PRs can enroll.';
    case 'runner-or-ci-degraded':
      return 'Inspect runner-health / Actions queue; rerun failed required workflows on ready heads.';
    default:
      return 'Investigate merge-queue supply and enrollment receipts.';
  }
}

export function classifyEmptyQueue(snapshot) {
  const depth = snapshot.queueDepth ?? 0;
  if (depth !== 0) return null;
  if (!shippingDemand(snapshot)) return null;

  const prs = snapshot.openPrs ?? [];
  const evidence = {
    reviewHolds: prs.map(reviewMetadataHold).filter(Boolean),
    parkedDrafts: prs.map(parkedGreenDraft).filter(Boolean),
    heldPrs: prs
      .filter(pr => {
        const labels = labelSet(prLabelNames(pr));
        return [...labels].some(name => BLOCKING_LABELS.has(name));
      })
      .map(pr => ({
        number: pr.number,
        headSha: String(pr.headRefOid ?? pr.headSha ?? '').toLowerCase(),
        labels: [...labelSet(prLabelNames(pr))],
      })),
    dirtyPrs: prs.map(dirtyPr).filter(Boolean),
    cleanReady: prs.map(cleanUnqueuedReady).filter(Boolean),
    queueFreeze: snapshot.queueFreeze ?? null,
    runnerHealth: snapshot.runnerHealth ?? null,
  };

  let rootCause;
  if (evidence.reviewHolds.length > 0) {
    rootCause = 'review-metadata-hold';
  } else if (evidence.parkedDrafts.length > 0) {
    rootCause = 'parked-green-draft';
  } else if (
    evidence.queueFreeze === '1' ||
    (evidence.heldPrs.length > 0 &&
      evidence.cleanReady.length === 0 &&
      evidence.dirtyPrs.length === 0)
  ) {
    rootCause = 'queue-freeze-or-hold';
  } else if (evidence.dirtyPrs.length > 0) {
    rootCause = 'dirty-or-conflict';
  } else if (evidence.cleanReady.length === 0) {
    rootCause = 'zero-ready-supply';
  } else if (
    (evidence.runnerHealth?.queuedRuns ?? 0) > 200 ||
    (evidence.runnerHealth?.recentCiFailureRate ?? 0) > 0.35
  ) {
    rootCause = 'runner-or-ci-degraded';
  } else {
    rootCause = 'zero-ready-supply';
  }

  const primaryPrs =
    rootCause === 'review-metadata-hold'
      ? evidence.reviewHolds
      : rootCause === 'parked-green-draft'
        ? evidence.parkedDrafts
        : rootCause === 'dirty-or-conflict'
          ? evidence.dirtyPrs
          : rootCause === 'queue-freeze-or-hold'
            ? evidence.heldPrs
            : evidence.cleanReady.length
              ? evidence.cleanReady
              : evidence.heldPrs;
  const prRows =
    primaryPrs.length > 0
      ? primaryPrs
      : prs.map(pr => ({
          number: pr.number,
          headSha: String(pr.headRefOid ?? pr.headSha ?? '').toLowerCase(),
        }));

  return {
    schema: SCHEMA,
    repo: snapshot.repo,
    queueDepth: depth,
    rootCause,
    evidence,
    prs: prRows.slice(0, 8),
    topUnblockAction: topUnblockAction(rootCause, evidence),
  };
}

export function buildFailureEvent(
  report,
  { runUrl = '', now = new Date().toISOString() } = {}
) {
  const prLines = (report.prs ?? [])
    .map(row => {
      const sha = row.headSha ?? 'unknown';
      const short =
        typeof sha === 'string' && sha.length > 7 ? sha.slice(0, 7) : sha;
      return `#${row.number}@${short}`;
    })
    .join(', ');
  const detail = [
    `repo: ${report.repo}`,
    `queueDepth: 0`,
    `rootCause: ${report.rootCause}`,
    `prs: ${prLines || 'none listed'}`,
    `topUnblockAction: ${report.topUnblockAction}`,
  ].join('\n');
  return buildFactoryFailure({
    source: `empty-queue-investigator:${report.repo}`,
    severity: 'P1',
    owner: 'jovie-ci',
    link: runUrl || `https://github.com/${report.repo}/actions`,
    firstSeen: now,
    fingerprint: `empty-queue-investigator:${report.repo}:${report.rootCause}`,
    needsTim: false,
    detail,
  });
}

export function linearIssueBody(report, { runUrl = '' } = {}) {
  const prRows = (report.prs ?? [])
    .map(row => `- #${row.number} \`${row.headSha ?? 'unknown'}\``)
    .join('\n');
  return [
    '## Always Be Shipping — empty merge queue investigation',
    '',
    `**Repo:** ${report.repo}`,
    `**Queue depth:** 0`,
    `**Root cause:** \`${report.rootCause}\``,
    '',
    '### PRs (numbers + SHAs)',
    prRows || '_No PR rows classified; see factory failure detail._',
    '',
    '### Top unblock action',
    report.topUnblockAction,
    '',
    runUrl ? `**Run:** ${runUrl}` : null,
    `**Schema:** ${SCHEMA}`,
  ]
    .filter(Boolean)
    .join('\n');
}

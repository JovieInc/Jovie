import { ADMISSION_BLOCKING_LABELS } from '../lib/admission-hold-labels.mjs';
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
  'ready-not-enrolled',
]);

const BLOCKING_LABELS = new Set(ADMISSION_BLOCKING_LABELS);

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
  if (
    pr.isDraft ||
    hasParkMarker(pr.body) ||
    pr.isCrossRepository ||
    pr.labels?.pageInfo?.hasNextPage
  )
    return null;
  const mergeState = String(pr.mergeStateStatus ?? '').toUpperCase();
  if (!GREENISH_MERGE_STATES.has(mergeState) && mergeState !== 'BLOCKED')
    return null;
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
  if (
    !GREENISH_MERGE_STATES.has(mergeState) &&
    !['BLOCKED', 'DRAFT'].includes(mergeState)
  ) {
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
  if (
    pr.isDraft ||
    hasParkMarker(pr.body) ||
    pr.isCrossRepository ||
    pr.labels?.pageInfo?.hasNextPage
  )
    return null;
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
  return (snapshot.openPrs ?? []).length > 0 || snapshot.backlogCount > 0;
}

export function topUnblockAction(rootCause, evidence) {
  const first = (rows, field = 'number') =>
    rows?.[0]?.[field] != null ? `#${rows[0][field]}` : 'see evidence';
  switch (rootCause) {
    case 'review-metadata-hold':
      return `Check the exact-head Capy review receipt with the PR owner of ${first(evidence.reviewHolds)} (${evidence.reviewHolds?.[0]?.reason ?? 'review-metadata'}).`;
    case 'parked-green-draft':
      return `The PR owner decides when the park marker on green draft ${first(evidence.parkedDrafts)} (${evidence.parkedDrafts?.[0]?.headSha?.slice(0, 7) ?? 'head'}) can be released.`;
    case 'queue-freeze-or-hold':
      if (evidence.queueFreeze === '1') {
        return 'QUEUE_FREEZE=1: the repository freeze owner must decide when admission can resume.';
      }
      return `Respect ${evidence.heldPrs[0].labels.join(', ')} on ${first(evidence.heldPrs)}; the hold owner or enforcing controller decides release.`;
    case 'dirty-or-conflict':
      return `Restack or resolve merge conflicts on ${first(evidence.dirtyPrs)} (${evidence.dirtyPrs?.[0]?.mergeStateStatus ?? 'DIRTY'}).`;
    case 'ready-not-enrolled':
      return `Inspect Green Enroll receipts for ${first(evidence.cleanReady)} on the current head.`;
    case 'zero-ready-supply':
      return evidence.backlogCount
        ? `Check admission for ${evidence.backlogCount} qualified backlog items with the lane owner.`
        : 'Check pending checks and draft readiness with the PR owners.';
    case 'runner-or-ci-degraded': {
      const { queuedRuns, recentCiFailureRate } = evidence.runnerHealth;
      const failures =
        recentCiFailureRate == null
          ? 'unknown'
          : `${Math.round(recentCiFailureRate * 100)}%`;
      return `Inspect runner health before retrying checks: ${queuedRuns ?? 'unknown'} queued runs, ${failures} recent merge-group CI failures.`;
    }
    default:
      return 'Investigate merge-queue supply and enrollment receipts.';
  }
}

export function classifyEmptyQueue(snapshot) {
  const depth = snapshot.queueDepth;
  if (depth !== 0) return null;
  if (!shippingDemand(snapshot)) return null;

  const prs = snapshot.openPrs ?? [];
  const evidence = {
    backlogCount: snapshot.backlogCount ?? 0,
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
        labels: [...labelSet(prLabelNames(pr))].filter(label =>
          BLOCKING_LABELS.has(label)
        ),
      })),
    dirtyPrs: prs.map(dirtyPr).filter(Boolean),
    cleanReady: prs.map(cleanUnqueuedReady).filter(Boolean),
    queueFreeze: snapshot.queueFreeze ?? null,
    runnerHealth: snapshot.runnerHealth ?? null,
  };

  let rootCause;
  if (evidence.queueFreeze === '1') {
    rootCause = 'queue-freeze-or-hold';
  } else if (
    (evidence.runnerHealth?.queuedRuns ?? 0) > 200 ||
    (evidence.runnerHealth?.recentCiFailureRate ?? 0) > 0.35
  ) {
    rootCause = 'runner-or-ci-degraded';
  } else if (evidence.cleanReady.length) {
    rootCause = 'ready-not-enrolled';
  } else if (evidence.heldPrs.length) {
    rootCause = 'queue-freeze-or-hold';
  } else if (evidence.reviewHolds.length) {
    rootCause = 'review-metadata-hold';
  } else if (evidence.parkedDrafts.length) {
    rootCause = 'parked-green-draft';
  } else if (evidence.dirtyPrs.length) {
    rootCause = 'dirty-or-conflict';
  } else {
    rootCause = 'zero-ready-supply';
  }
  const prRows = prs.map(pr => ({
    number: pr.number,
    headSha: String(pr.headRefOid ?? pr.headSha ?? '').toLowerCase(),
  }));
  return {
    schema: SCHEMA,
    repo: snapshot.repo,
    queueDepth: depth,
    rootCause,
    inventoryTruncated: snapshot.inventoryTruncated === true,
    evidence,
    prs: prRows,
    topUnblockAction: topUnblockAction(rootCause, evidence),
  };
}

export function buildFailureEvent(
  report,
  { runUrl = '', now = new Date().toISOString() } = {}
) {
  const prLines = (report.prs ?? [])
    .map(row => `#${row.number}@${row.headSha}`)
    .join(', ');
  const detail = [
    `Always Be Shipping — ${report.repo}`,
    `queueDepth: 0`,
    `rootCause: ${report.rootCause}`,
    `prs: ${prLines || 'none listed'}`,
    ...(report.inventoryTruncated
      ? ['PR inventory is limited to the first 100 open main-targeting PRs.']
      : []),
    `topUnblockAction: ${report.topUnblockAction}`,
  ].join('\n');
  return buildFactoryFailure({
    source: `empty-queue-investigator:${report.repo}`,
    severity: 'P1',
    owner: 'jovie-ci',
    link: runUrl || `https://github.com/${report.repo}/actions`,
    firstSeen: now,
    fingerprint: `empty-queue-investigator:${report.repo}`,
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
    report.inventoryTruncated
      ? '_Inventory is limited to the first 100 open main-targeting PRs._'
      : null,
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

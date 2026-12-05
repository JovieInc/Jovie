import type { FunnelStage, FunnelView } from '@/lib/analytics/funnel-view';
import { surfaceEvidenceProblem } from '../../../../../scripts/lib/prod-cert-evidence.mjs';
import { isSurfaceCertifiedOn } from './prod-golden-path-carry';
import {
  PROD_GOLDEN_PATH_SURFACES,
  type ProdGoldenPathLedger,
  type ProdGoldenPathReceipt,
  type ProdGoldenPathSurfaceId,
} from './prod-golden-path-ledger';

// A receipt is current while its inputs are: the live build (commit) and,
// when both sides name one, the live deployment (a redeploy of the same commit
// can change its config). It never ages out with time (Tim, 2026-11-28: "a
// certification shouldn't expire unless the code changes"; JOV-14402).

// The artist starts at their own public profile. Landing and smartlinks are
// additional certified entry points and follow the core journey in the view.
const JOURNEY_ORDER = [
  'public-profile',
  'claim',
  'signup-signin',
  'checkout',
  'onboarding',
  'chat',
  'landing',
  'smartlink',
] as const satisfies readonly ProdGoldenPathSurfaceId[];

function proofDetail(receipt: ProdGoldenPathReceipt): string {
  const sources = receipt.checks.flatMap(check => {
    const evidence = check.evidence;
    return evidence
      ? [
          `${evidence.environment} (${evidence.origin}, build ${evidence.appSha.slice(0, 8)}, ${evidence.deploymentId})`,
        ]
      : [];
  });
  return `Checks passed in ${[...new Set(sources)].join('; ')}.`.slice(
    0,
    2_000
  );
}

export function goldenPathFunnelView(
  ledger: ProdGoldenPathLedger | null,
  liveSha: string | null,
  now: number,
  liveDeploymentId?: string | null
): FunnelView {
  const stages = JOURNEY_ORDER.map((id): FunnelStage => {
    const receipt = ledger?.surfaces[id]?.latest;
    const observed = receipt ? Date.parse(receipt.endedAt) : NaN;
    const age = now - observed;
    const label = PROD_GOLDEN_PATH_SURFACES[id].title;

    if (!receipt || !liveSha || !Number.isFinite(age) || age < 0) {
      return { id, label, status: 'unknown' };
    }
    const evidenceUrl = [receipt.runUrl, receipt.issueUrl].find(
      (url): url is string => Boolean(url && /^https?:\/\//i.test(url))
    );
    if (
      receipt.sha !== liveSha ||
      (liveDeploymentId &&
        receipt.deploymentId &&
        receipt.deploymentId !== liveDeploymentId)
    ) {
      return { id, label, status: 'stale', evidenceUrl };
    }
    const failedCheck = receipt.checks.find(check => check.status === 'failed');
    if (receipt.status === 'failed') {
      return {
        id,
        label,
        status: 'failed',
        evidenceUrl,
        detail: failedCheck?.summary || 'Release check failed.',
      };
    }
    if (receipt.status === 'blocked') {
      return {
        id,
        label,
        status: 'blocked',
        evidenceUrl,
        detail: receipt.blocker || 'Some release checks could not run.',
      };
    }
    if (receipt.checks.some(check => check.status === 'skipped')) {
      return { id, label, status: 'skipped', evidenceUrl };
    }
    const problem = surfaceEvidenceProblem(receipt.checks, id, {
      appSha: liveSha,
      deploymentId: receipt.deploymentId,
      carriedFrom: receipt.carriedFrom?.sha,
    });
    if (problem || !isSurfaceCertifiedOn(ledger?.surfaces[id], liveSha)) {
      return {
        id,
        label,
        status: 'blocked',
        evidenceUrl,
        detail:
          problem || 'Required case proof is not qualified for this release.',
      };
    }
    return {
      id,
      label,
      status: 'verified',
      evidenceUrl,
      detail: proofDetail(receipt),
    };
  });

  const bottleneck =
    stages.find(stage => stage.status === 'failed') ??
    stages.find(stage => stage.status === 'blocked');
  return {
    title: 'Golden Path',
    caption: liveSha
      ? `Live production build ${liveSha.slice(0, 8)} · Verified stages require qualified checks; proof environments are shown per stage`
      : 'Live production build unavailable',
    stages,
    bottleneckId: bottleneck?.id ?? null,
  };
}

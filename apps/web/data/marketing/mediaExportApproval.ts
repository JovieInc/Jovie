import type {
  MARKETING_MEDIA_EXPORT_SCHEMA,
  MarketingMediaExportFinding,
  MarketingMediaExportOutputProfile,
} from './mediaExport';
import type { MarketingMediaRecipeId } from './mediaRecipes';

export interface MarketingMediaExportOutputReceipt {
  readonly profile: MarketingMediaExportOutputProfile;
  readonly assetHash: string;
  readonly width: number;
  readonly height: number;
  readonly format: string;
  readonly rightsProvenance: string;
  readonly carriedForward: boolean;
}

export interface MarketingMediaExportReceipt {
  readonly schema: typeof MARKETING_MEDIA_EXPORT_SCHEMA;
  readonly cacheKey: string;
  readonly fixtureId: string;
  readonly sourceRevision: string;
  readonly recipeId: MarketingMediaRecipeId;
  readonly recipeVersion: string;
  readonly tokenPolicyVersion: string;
  readonly rendererVersion: string;
  readonly outputs: readonly MarketingMediaExportOutputReceipt[];
  readonly receiptDigest: string;
  readonly approved: boolean;
  readonly approvalEvidenceId?: string;
}

export function computeReceiptDigest(
  receipt: Omit<
    MarketingMediaExportReceipt,
    'receiptDigest' | 'approved' | 'approvalEvidenceId'
  >
): string {
  return JSON.stringify([
    receipt.schema,
    receipt.cacheKey,
    receipt.fixtureId,
    receipt.sourceRevision,
    receipt.recipeId,
    receipt.recipeVersion,
    receipt.tokenPolicyVersion,
    receipt.rendererVersion,
    [...receipt.outputs].sort((a, b) => a.profile.localeCompare(b.profile)),
  ]);
}

export function hasCurrentApproval(
  receipt: MarketingMediaExportReceipt
): boolean {
  return (
    receipt.approved &&
    Boolean(receipt.approvalEvidenceId?.trim()) &&
    receipt.receiptDigest === computeReceiptDigest(receipt)
  );
}

export interface MarketingMediaExportApprovalEvidence {
  readonly approvedReceiptDigest: string;
  readonly approvalEvidenceId: string;
}

export type MarketingMediaExportApprovalResult =
  | { readonly ok: true; readonly receipt: MarketingMediaExportReceipt }
  | {
      readonly ok: false;
      readonly findings: readonly MarketingMediaExportFinding[];
    };

/**
 * A successful `execute` never self-approves (JOV-6250: "a generated success
 * flag does not approve its own artifact"). Promotion is this separate step,
 * gated on the caller re-stating the exact receipt digest it reviewed — a
 * digest that no longer matches (stale or changed output) is rejected.
 */
export function approveMarketingMediaExportReceipt(
  receipt: MarketingMediaExportReceipt,
  evidence: MarketingMediaExportApprovalEvidence
): MarketingMediaExportApprovalResult {
  if (
    evidence.approvedReceiptDigest !== receipt.receiptDigest ||
    receipt.receiptDigest !== computeReceiptDigest(receipt)
  ) {
    return {
      ok: false,
      findings: [
        {
          code: 'stale-approval-hash',
          subject: receipt.fixtureId,
          message:
            'The approval evidence digest does not match the current receipt. Re-review before approving.',
        },
      ],
    };
  }
  if (!evidence.approvalEvidenceId.trim()) {
    return {
      ok: false,
      findings: [
        {
          code: 'missing-approval-evidence',
          subject: receipt.fixtureId,
          message:
            'Approval requires a scoped evidence id, not a bare success flag.',
        },
      ],
    };
  }

  return {
    ok: true,
    receipt: {
      ...receipt,
      approved: true,
      approvalEvidenceId: evidence.approvalEvidenceId,
    },
  };
}

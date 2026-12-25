/** Counter-claims on a verified page. Pure module: no I/O. */
import {
  type ClaimDispute,
  type ClaimVerificationRecord,
  compareProofStrength,
  currentProofEvidence,
  type DisputeOutcome,
  type ProofEvidence,
  type ProofMethod,
} from './claim-verification';

/**
 * Counter-claim. Only a verified page can be disputed, and only with proof at
 * least as strong as the current owner's, so a bare claim cannot freeze a real
 * artist. The page stays up, frozen. Returns null otherwise.
 */
export function openDispute(
  record: ClaimVerificationRecord | null,
  input: {
    readonly claimantProofMethod: ProofMethod;
    readonly claimantDomainLinked?: boolean;
    readonly at: Date;
  }
): ClaimVerificationRecord | null {
  if (record?.status !== 'verified') return null;
  if (input.claimantProofMethod === 'legacy') return null;
  const claimant: ProofEvidence = {
    method: input.claimantProofMethod,
    domainLinked: input.claimantDomainLinked,
  };
  if (compareProofStrength(claimant, currentProofEvidence(record)) < 0) {
    return null;
  }
  return {
    ...record,
    status: 'disputed',
    dispute: {
      claimantProofMethod: input.claimantProofMethod,
      ...(input.claimantDomainLinked === undefined
        ? {}
        : { claimantDomainLinked: input.claimantDomainLinked }),
      openedAt: input.at.toISOString(),
    },
  };
}

/**
 * Human decision on an open dispute. `keep` and `transfer` return the page to
 * verified (a transfer carries the claimant's proof; moving ownership is the
 * caller's job), `take_down` removes it. Returns null unless disputed.
 */
export function resolveDispute(
  record: ClaimVerificationRecord | null,
  input: {
    readonly outcome: DisputeOutcome;
    readonly decidedBy: string | null;
    readonly at: Date;
  }
): ClaimVerificationRecord | null {
  if (record?.status !== 'disputed' || !record.dispute) return null;
  const decidedAt = input.at.toISOString();
  const dispute: ClaimDispute = {
    ...record.dispute,
    outcome: input.outcome,
    decidedAt,
    decidedBy: input.decidedBy,
  };
  if (input.outcome === 'take_down') {
    return { ...record, status: 'taken_down', dispute };
  }
  if (input.outcome === 'keep') {
    return { ...record, status: 'verified', dispute };
  }
  return {
    ...record,
    status: 'verified',
    proofMethod: record.dispute.claimantProofMethod,
    proofDomainLinked: record.dispute.claimantDomainLinked === true,
    verifiedAt: decidedAt,
    dispute,
  };
}

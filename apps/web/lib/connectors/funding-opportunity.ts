export { FUNDING_OPPORTUNITY_KIND } from './suggested-action-kinds';

import { FUNDING_OPPORTUNITY_KIND } from './suggested-action-kinds';

export const FUNDING_OPPORTUNITY_TYPES = [
  'grant',
  'fellowship',
  'residency',
  'prize',
  'other',
] as const;

export type FundingOpportunityType = (typeof FUNDING_OPPORTUNITY_TYPES)[number];

export interface FundingOpportunityData {
  readonly title: string;
  readonly programName: string;
  readonly funderName: string;
  readonly opportunityType: FundingOpportunityType;
  readonly awardMinCents: number;
  readonly awardMaxCents: number;
  readonly currency: string;
  readonly deadlineAt: string;
  readonly eligibilitySummary: string;
  readonly sourceUrl: string;
  readonly sourceLabel: string;
  readonly observedAt: string;
  readonly evidenceStatus: 'verified';
  readonly disciplines: readonly string[];
  readonly geographicScope: string;
  readonly matchScore: number;
  readonly matchReasons: readonly string[];
  readonly externalSendApproved: false;
  readonly submissionApprovalId: null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isFiniteNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isOpportunityType(value: unknown): value is FundingOpportunityType {
  return (
    typeof value === 'string' &&
    (FUNDING_OPPORTUNITY_TYPES as readonly string[]).includes(value)
  );
}

function isIsoDateTime(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function isStringArray(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.every(item => typeof item === 'string' && item.trim().length > 0)
  );
}

export function parseFundingOpportunity(
  kind: string,
  payload: unknown
): FundingOpportunityData | null {
  if (kind !== FUNDING_OPPORTUNITY_KIND) return null;
  if (!payload || typeof payload !== 'object') return null;

  const candidate = payload as Record<string, unknown>;
  if (
    !isNonEmptyString(candidate.title) ||
    !isNonEmptyString(candidate.programName) ||
    !isNonEmptyString(candidate.funderName) ||
    !isOpportunityType(candidate.opportunityType) ||
    !isFiniteNonNegativeNumber(candidate.awardMinCents) ||
    !isFiniteNonNegativeNumber(candidate.awardMaxCents) ||
    candidate.awardMinCents > candidate.awardMaxCents ||
    !isNonEmptyString(candidate.currency) ||
    candidate.currency.trim().toUpperCase() !== 'USD' ||
    !isIsoDateTime(candidate.deadlineAt) ||
    !isNonEmptyString(candidate.eligibilitySummary) ||
    !isNonEmptyString(candidate.sourceUrl) ||
    !isNonEmptyString(candidate.sourceLabel) ||
    !isIsoDateTime(candidate.observedAt) ||
    candidate.evidenceStatus !== 'verified' ||
    !isStringArray(candidate.disciplines) ||
    !isNonEmptyString(candidate.geographicScope) ||
    !isFiniteNonNegativeNumber(candidate.matchScore) ||
    candidate.matchScore < 0 ||
    candidate.matchScore > 100 ||
    !isStringArray(candidate.matchReasons) ||
    candidate.matchReasons.length === 0 ||
    candidate.externalSendApproved !== false ||
    candidate.submissionApprovalId !== null
  ) {
    return null;
  }

  return {
    title: candidate.title.trim(),
    programName: candidate.programName.trim(),
    funderName: candidate.funderName.trim(),
    opportunityType: candidate.opportunityType,
    awardMinCents: candidate.awardMinCents,
    awardMaxCents: candidate.awardMaxCents,
    currency: candidate.currency.trim().toUpperCase(),
    deadlineAt: candidate.deadlineAt,
    eligibilitySummary: candidate.eligibilitySummary.trim(),
    sourceUrl: candidate.sourceUrl.trim(),
    sourceLabel: candidate.sourceLabel.trim(),
    observedAt: candidate.observedAt,
    evidenceStatus: 'verified',
    disciplines: candidate.disciplines.map(d => d.trim()),
    geographicScope: candidate.geographicScope.trim(),
    matchScore: candidate.matchScore,
    matchReasons: candidate.matchReasons.map(r => r.trim()),
    externalSendApproved: false,
    submissionApprovalId: null,
  };
}

function formatCompactMoney(cents: number, currency: string): string {
  const amount = cents / 100;
  const formatted =
    amount >= 1000
      ? `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(amount / 1000)}k`
      : new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(
          amount
        );
  return currency === 'USD' ? `$${formatted}` : `${formatted} ${currency}`;
}

export function formatFundingOpportunityMetadata(
  opportunity: FundingOpportunityData
): string {
  const award =
    opportunity.awardMinCents === opportunity.awardMaxCents
      ? formatCompactMoney(opportunity.awardMinCents, opportunity.currency)
      : `${formatCompactMoney(opportunity.awardMinCents, opportunity.currency)}-${formatCompactMoney(opportunity.awardMaxCents, opportunity.currency)}`;
  const deadline = new Date(opportunity.deadlineAt).toLocaleDateString(
    'en-US',
    {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    }
  );
  return `${award} · ${opportunity.funderName} · ${opportunity.opportunityType} · due ${deadline} · match ${opportunity.matchScore.toFixed(0)} · ${opportunity.sourceLabel}`;
}

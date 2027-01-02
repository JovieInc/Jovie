import type { FundingOpportunityData } from './funding-opportunity';
import type { CreatorFundingProfile } from './funding-opportunity-match';

export interface FundingApplicationDraftSections {
  readonly projectSummary: string;
  readonly artistStatement: string;
  readonly budgetNarrative: string;
  readonly timeline: string;
}

export interface FundingApplicationDraftEval {
  readonly tailoringScore: number;
  readonly specificityScore: number;
  readonly evidenceScore: number;
  readonly completenessScore: number;
  readonly compositeScore: number;
}

export interface FundingApplicationDraft {
  readonly opportunityTitle: string;
  readonly programName: string;
  readonly sections: FundingApplicationDraftSections;
  readonly eval: FundingApplicationDraftEval;
}

const BANNED_VOICE =
  /\b(game[- ]changer|synerg(y|ies)|leverage our brand|world[- ]class)\b/i;

function countHits(haystack: string, needles: readonly string[]): number {
  const lower = haystack.toLowerCase();
  return needles.reduce(
    (count, needle) =>
      lower.includes(needle.toLowerCase()) ? count + 1 : count,
    0
  );
}

function scoreTailoring(text: string, creator: CreatorFundingProfile): number {
  const tokens = [
    creator.displayName,
    ...creator.primaryDisciplines,
    ...creator.interests,
    creator.careerStage,
  ].filter(Boolean);
  const hits = countHits(text, tokens);
  return Math.min(100, 35 + hits * 12);
}

function scoreSpecificity(
  text: string,
  opportunity: FundingOpportunityData
): number {
  const tokens = [
    opportunity.programName,
    opportunity.funderName,
    opportunity.opportunityType,
    ...opportunity.disciplines,
  ];
  const hits = countHits(text, tokens);
  let score = 30 + hits * 10;
  if (/\$\d/.test(text) || /\d{4}/.test(text)) score += 10;
  if (BANNED_VOICE.test(text)) score -= 25;
  return Math.max(0, Math.min(100, score));
}

function scoreEvidence(
  text: string,
  opportunity: FundingOpportunityData
): number {
  let score = 40;
  if (text.includes(opportunity.sourceUrl)) score += 25;
  if (
    text
      .toLowerCase()
      .includes(opportunity.eligibilitySummary.slice(0, 24).toLowerCase())
  ) {
    score += 20;
  }
  if (text.includes('verified')) score += 5;
  return Math.min(100, score);
}

function scoreCompleteness(sections: FundingApplicationDraftSections): number {
  const parts = Object.values(sections);
  const nonEmpty = parts.filter(part => part.trim().length >= 40).length;
  return Math.min(100, nonEmpty * 25);
}

export function evaluateFundingApplicationDraft(input: {
  readonly sections: FundingApplicationDraftSections;
  readonly creator: CreatorFundingProfile;
  readonly opportunity: FundingOpportunityData;
}): FundingApplicationDraftEval {
  const joined = Object.values(input.sections).join('\n');
  const tailoringScore = scoreTailoring(joined, input.creator);
  const specificityScore = scoreSpecificity(joined, input.opportunity);
  const evidenceScore = scoreEvidence(joined, input.opportunity);
  const completenessScore = scoreCompleteness(input.sections);
  const compositeScore = Math.round(
    tailoringScore * 0.3 +
      specificityScore * 0.3 +
      evidenceScore * 0.2 +
      completenessScore * 0.2
  );
  return {
    tailoringScore,
    specificityScore,
    evidenceScore,
    completenessScore,
    compositeScore,
  };
}

/**
 * Deterministic, eval-backed first draft — not sent externally until explicit approval.
 */
export function draftFundingApplication(input: {
  readonly creator: CreatorFundingProfile;
  readonly opportunity: FundingOpportunityData;
}): FundingApplicationDraft {
  const { creator, opportunity } = input;
  const awardK = Math.round(opportunity.awardMaxCents / 100_000) / 10;
  const sections: FundingApplicationDraftSections = {
    projectSummary: `${creator.displayName} proposes a ${opportunity.opportunityType} project aligned with ${opportunity.programName} (${opportunity.funderName}). The work sits at the intersection of ${opportunity.disciplines.join(' and ')}, drawing on ${creator.primaryDisciplines.join(', ')} practice and interests in ${creator.interests.join(', ')}.`,
    artistStatement: `As a ${creator.careerStage} creator based in ${creator.countryCode.toUpperCase()}, ${creator.displayName} will use this support to deepen work that meets the program eligibility: ${opportunity.eligibilitySummary}`,
    budgetNarrative: `Requested support up to $${awardK}k covers production, documentation, and limited travel consistent with ${opportunity.geographicScope} scope. Figures mirror the published award range and stay within verified program terms at ${opportunity.sourceUrl}.`,
    timeline: `Drafting began after verified discovery on ${opportunity.observedAt.slice(0, 10)} with submission targeted before ${opportunity.deadlineAt.slice(0, 10)}. Milestones: outline (week 1), work sample lock (week 3), final review before user-approved send.`,
  };
  const evalResult = evaluateFundingApplicationDraft({
    sections,
    creator,
    opportunity,
  });
  return {
    opportunityTitle: opportunity.title,
    programName: opportunity.programName,
    sections,
    eval: evalResult,
  };
}

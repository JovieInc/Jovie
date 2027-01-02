import type { FundingOpportunityType } from './funding-opportunity';

export interface CreatorFundingProfile {
  readonly displayName: string;
  readonly primaryDisciplines: readonly string[];
  readonly countryCode: string;
  readonly careerStage: 'emerging' | 'mid' | 'established';
  readonly interests: readonly string[];
}

export interface FundingOpportunityMatchInput {
  readonly opportunityType: FundingOpportunityType;
  readonly disciplines: readonly string[];
  readonly geographicScope: string;
  readonly eligibilitySummary: string;
  readonly awardMaxCents: number;
  readonly deadlineAt: string;
}

export interface FundingOpportunityMatchResult {
  readonly score: number;
  readonly reasons: readonly string[];
  readonly flagged: boolean;
}

const DISCIPLINE_SYNONYMS: Readonly<Record<string, readonly string[]>> = {
  music: ['musician', 'composer', 'songwriter', 'producer', 'audio'],
  visual_art: ['painter', 'sculptor', 'illustrator', 'photography', 'film'],
  writing: ['author', 'poet', 'playwright', 'journalist'],
  performance: ['theater', 'dance', 'acting', 'choreography'],
};

function normalizeToken(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, '_');
}

function disciplineOverlap(
  creator: readonly string[],
  opportunity: readonly string[]
): string[] {
  const creatorSet = new Set(creator.map(normalizeToken));
  const hits: string[] = [];
  for (const discipline of opportunity) {
    const key = normalizeToken(discipline);
    if (creatorSet.has(key)) {
      hits.push(discipline);
      continue;
    }
    const synonyms = DISCIPLINE_SYNONYMS[key];
    if (synonyms?.some(s => creatorSet.has(normalizeToken(s)))) {
      hits.push(discipline);
    }
  }
  return hits;
}

function geographicFit(
  creatorCountry: string,
  scope: string,
  eligibility: string
): boolean {
  const haystack = `${scope} ${eligibility}`.toLowerCase();
  const country = creatorCountry.trim().toLowerCase();
  if (haystack.includes('worldwide') || haystack.includes('international')) {
    return true;
  }
  if (country === 'us' || country === 'usa' || country === 'united states') {
    return /\b(us|usa|united states|national)\b/i.test(haystack);
  }
  return haystack.includes(country);
}

function careerStageFit(
  stage: CreatorFundingProfile['careerStage'],
  eligibility: string
): boolean {
  const text = eligibility.toLowerCase();
  if (stage === 'emerging') {
    return !/\b(legend|lifetime|retrospective only)\b/.test(text);
  }
  if (stage === 'established') {
    return !/\b(first[- ]time|student only|under 25)\b/.test(text);
  }
  return true;
}

function daysUntil(iso: string, nowMs: number): number {
  return (Date.parse(iso) - nowMs) / 86_400_000;
}

/**
 * Deterministic creator↔opportunity matcher for grants, fellowships, and residencies.
 * Scores 0–100; `flagged` when score ≥ 60 (surfaced to Inbox / Ovie).
 */
export function matchFundingOpportunity(
  creator: CreatorFundingProfile,
  opportunity: FundingOpportunityMatchInput,
  nowMs: number = Date.now()
): FundingOpportunityMatchResult {
  const reasons: string[] = [];
  let score = 0;

  const disciplineHits = disciplineOverlap(
    creator.primaryDisciplines,
    opportunity.disciplines
  );
  if (disciplineHits.length > 0) {
    score += Math.min(40, 20 + disciplineHits.length * 10);
    reasons.push(`Discipline fit: ${disciplineHits.join(', ')}`);
  }

  if (
    geographicFit(
      creator.countryCode,
      opportunity.geographicScope,
      opportunity.eligibilitySummary
    )
  ) {
    score += 20;
    reasons.push('Geographic eligibility looks compatible');
  }

  if (careerStageFit(creator.careerStage, opportunity.eligibilitySummary)) {
    score += 15;
    reasons.push(`Career stage (${creator.careerStage}) fits eligibility text`);
  }

  const interestHits = creator.interests.filter(interest =>
    opportunity.eligibilitySummary
      .toLowerCase()
      .includes(interest.toLowerCase())
  );
  if (interestHits.length > 0) {
    score += Math.min(15, interestHits.length * 5);
    reasons.push(`Interest overlap: ${interestHits.join(', ')}`);
  }

  const days = daysUntil(opportunity.deadlineAt, nowMs);
  let deadlineOpen = true;
  if (days >= 14) {
    score += 10;
    reasons.push('Deadline leaves time to draft');
  } else if (days >= 0) {
    score += 4;
    reasons.push('Deadline is soon — prioritize if you pursue');
  } else {
    score -= 30;
    deadlineOpen = false;
    reasons.push('Deadline has passed');
  }

  if (opportunity.awardMaxCents >= 5_000_00) {
    score += 5;
    reasons.push('Award size is material');
  }

  const clamped = Math.max(0, Math.min(100, score));
  return {
    score: clamped,
    reasons,
    flagged: deadlineOpen && clamped >= 60,
  };
}

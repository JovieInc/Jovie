import { describe, expect, it } from 'vitest';
import {
  draftFundingApplication,
  evaluateFundingApplicationDraft,
} from './funding-application-draft';
import { parseFundingOpportunity } from './funding-opportunity';
import { FUNDING_OPPORTUNITY_KIND } from './suggested-action-kinds';

const opportunity = parseFundingOpportunity(FUNDING_OPPORTUNITY_KIND, {
  title: 'Music Creator Fund 2027',
  programName: 'Music Creator Fund',
  funderName: 'Arts Alliance',
  opportunityType: 'grant',
  awardMinCents: 2_500_00,
  awardMaxCents: 10_000_00,
  currency: 'USD',
  deadlineAt: '2027-03-01T23:59:59.000Z',
  eligibilitySummary: 'US-based independent musicians and composers.',
  sourceUrl: 'https://example.org/music-creator-fund',
  sourceLabel: 'Arts Alliance grants portal',
  observedAt: '2027-01-01T12:00:00.000Z',
  evidenceStatus: 'verified',
  disciplines: ['music', 'composition'],
  geographicScope: 'United States',
  matchScore: 78,
  matchReasons: ['Discipline fit: music'],
  externalSendApproved: false,
  submissionApprovalId: null,
});

const creator = {
  displayName: 'Rae Lin',
  primaryDisciplines: ['music', 'composition'],
  countryCode: 'US',
  careerStage: 'mid' as const,
  interests: ['electronic', 'live performance'],
};

describe('funding application draft eval', () => {
  it('produces a draft with composite eval score', () => {
    expect(opportunity).not.toBeNull();
    const draft = draftFundingApplication({
      creator,
      opportunity: opportunity!,
    });
    expect(draft.eval.compositeScore).toBeGreaterThanOrEqual(60);
    expect(draft.sections.projectSummary).toContain('Rae Lin');
    expect(draft.sections.budgetNarrative).toContain(
      'https://example.org/music-creator-fund'
    );
  });

  it('scores empty sections poorly', () => {
    expect(opportunity).not.toBeNull();
    const evalResult = evaluateFundingApplicationDraft({
      creator,
      opportunity: opportunity!,
      sections: {
        projectSummary: '',
        artistStatement: '',
        budgetNarrative: '',
        timeline: '',
      },
    });
    expect(evalResult.compositeScore).toBeLessThan(40);
  });
});

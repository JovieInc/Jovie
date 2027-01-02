import { describe, expect, it } from 'vitest';
import { matchFundingOpportunity } from './funding-opportunity-match';

const creator = {
  displayName: 'Rae Lin',
  primaryDisciplines: ['music', 'composition'],
  countryCode: 'US',
  careerStage: 'mid' as const,
  interests: ['electronic', 'live performance'],
};

const opportunity = {
  opportunityType: 'grant' as const,
  disciplines: ['music', 'composition'],
  geographicScope: 'United States national',
  eligibilitySummary:
    'Independent musicians and composers producing original electronic and live performance work.',
  awardMaxCents: 10_000_00,
  deadlineAt: '2027-04-01T00:00:00.000Z',
};

describe('matchFundingOpportunity', () => {
  it('flags strong discipline and geography fits', () => {
    const result = matchFundingOpportunity(
      creator,
      opportunity,
      Date.parse('2027-01-15T00:00:00.000Z')
    );
    expect(result.flagged).toBe(true);
    expect(result.score).toBeGreaterThanOrEqual(60);
    expect(result.reasons.some(r => r.includes('Discipline'))).toBe(true);
  });

  it('does not flag expired deadlines', () => {
    const result = matchFundingOpportunity(
      creator,
      opportunity,
      Date.parse('2027-05-01T00:00:00.000Z')
    );
    expect(result.flagged).toBe(false);
    expect(result.reasons).toContain('Deadline has passed');
  });
});

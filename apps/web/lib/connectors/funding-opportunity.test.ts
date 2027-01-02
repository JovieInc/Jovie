import { describe, expect, it } from 'vitest';
import {
  formatFundingOpportunityMetadata,
  parseFundingOpportunity,
} from './funding-opportunity';
import { FUNDING_OPPORTUNITY_KIND } from './suggested-action-kinds';

const verifiedPayload = {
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
} as const;

describe('parseFundingOpportunity', () => {
  it('parses verified funding opportunities', () => {
    expect(
      parseFundingOpportunity(FUNDING_OPPORTUNITY_KIND, verifiedPayload)
    ).toMatchObject({
      title: 'Music Creator Fund 2027',
      matchScore: 78,
      externalSendApproved: false,
    });
  });

  it('rejects outbound-approved payloads', () => {
    expect(
      parseFundingOpportunity(FUNDING_OPPORTUNITY_KIND, {
        ...verifiedPayload,
        externalSendApproved: true,
      })
    ).toBeNull();
  });

  it('formats inbox metadata', () => {
    const parsed = parseFundingOpportunity(
      FUNDING_OPPORTUNITY_KIND,
      verifiedPayload
    );
    expect(parsed).not.toBeNull();
    const meta = formatFundingOpportunityMetadata(parsed!);
    expect(meta).toContain('Arts Alliance');
    expect(meta).toContain('match 78');
  });
});

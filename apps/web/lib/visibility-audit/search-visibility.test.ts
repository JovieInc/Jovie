import { describe, expect, it } from 'vitest';
import { TIM_WHITE_PROFILE } from '@/lib/tim-white';
import {
  projectSearchVisibility,
  type SearchVisibilityInput,
  searchVisibilityInputSchema,
} from './search-visibility';

const creatorProfileId = '00000000-0000-4000-8000-000000000001';
const { publicProfileUrl, name } = TIM_WHITE_PROFILE;
const pages = [
  { id: creatorProfileId, url: publicProfileUrl, kind: 'profile' as const },
];
const now = new Date('2026-11-24T12:00:00Z');

const row = {
  page: publicProfileUrl,
  query: 'Tim White producer',
  country: 'usa',
  device: 'MOBILE',
  impressions: 200,
  clicks: 1,
  averagePosition: 5,
} as const;

// Synthetic Search Console and SERP receipts on the real proof-account URL.
const baseline = {
  receiptId: 'fixture-baseline',
  source: 'bulk_export',
  property: 'sc-domain:jov.ie',
  collectedAt: '2026-11-19T12:00:00Z',
  startDate: '2026-11-17',
  endDate: '2026-11-18',
  coverage: 'complete_for_slice',
  rows: [row],
} as const;

function project(input: unknown) {
  return projectSearchVisibility(
    searchVisibilityInputSchema.parse(input),
    name,
    pages,
    now
  );
}

describe('artist search evidence', () => {
  it('projects exact owned URLs and a country-level opportunity alongside a city sample', () => {
    const input = {
      creatorProfileId,
      baseline: {
        ...baseline,
        rows: [
          row,
          { ...row, query: null },
          { ...row, page: 'https://jov.ie/tim-other' },
        ],
      },
      serp: {
        provider: 'google_serpapi',
        searchId: 'fixture-serp',
        fetchedAt: '2026-11-22T12:00:00Z',
        query: row.query,
        country: 'US',
        location: 'Los Angeles, California, United States',
        language: 'en',
        device: 'desktop',
        organicResults: [
          { position: 1, url: 'https://example.com/tim' },
          { position: 2, url: publicProfileUrl },
        ],
      },
    };
    const report = project(input);
    expect(report.ownedSearchPerformance.baseline).toMatchObject({
      excludedRows: 1,
      observations: [
        { country: 'usa', device: 'MOBILE', ctr: 0.005, entity: pages[0] },
        { query: null, demand: 'anonymized' },
      ],
    });
    expect(report.opportunities).toEqual([
      expect.objectContaining({
        country: 'usa',
        device: 'MOBILE',
        page: publicProfileUrl,
      }),
    ]);
    expect(project(input).opportunities).toEqual(report.opportunities);
    expect(report.observedSerpPresence.sample).toMatchObject({
      location: 'Los Angeles, California, United States',
      organicResults: [{ entity: null }, { position: 2, entity: pages[0] }],
    });
    expect(report.businessOutcomes).toBeNull();
  });

  it('compares matched windows after a separately receipted publication', () => {
    const first = project({ creatorProfileId, baseline });
    const input = {
      creatorProfileId,
      baseline,
      intervention: {
        opportunityKey: first.opportunities[0].key,
        publicationReceiptId: 'fixture-publication',
        publishedAt: '2026-11-20T12:00:00Z',
      },
      reobservation: {
        ...baseline,
        receiptId: 'fixture-reobserved',
        collectedAt: '2026-11-23T12:00:00Z',
        startDate: '2026-11-21',
        endDate: '2026-11-22',
        rows: [{ ...row, clicks: 8 }],
      },
      outcomes: {
        attributionReceiptId: 'fixture-qualified-actions',
        qualifiedVisits: 3,
        artistOrFanActions: 1,
        revenueMinorUnits: null,
        currency: 'USD',
      },
    } satisfies SearchVisibilityInput;
    const report = project(input);
    expect(report.opportunities).toEqual([]);
    expect(report.intervention).toMatchObject({
      status: 'google_reobserved',
      comparison: { baseline: { ctr: 0.005 }, after: { ctr: 0.04 } },
    });
    expect(report.businessOutcomes).toEqual(input.outcomes);
    const partial = project({
      ...input,
      reobservation: { ...input.reobservation, coverage: 'partial' },
    });
    expect(partial.intervention).toMatchObject({
      status: 'awaiting_comparable_evidence',
      comparison: null,
    });
    expect(partial.businessOutcomes).toBeNull();
  });

  it('excludes duplicate dimensions and withholds opportunities for stale snapshots', () => {
    expect(
      searchVisibilityInputSchema.safeParse({
        creatorProfileId,
        baseline: { ...baseline, rows: [row, row] },
      }).success
    ).toBe(false);
    const report = projectSearchVisibility(
      searchVisibilityInputSchema.parse({ creatorProfileId, baseline }),
      name,
      pages,
      new Date('2026-12-01T12:00:00Z')
    );
    expect(report.ownedSearchPerformance.baseline?.freshness).toBe('stale');
    expect(report.opportunities).toEqual([]);
  });
});

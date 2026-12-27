import { describe, expect, it } from 'vitest';
import {
  ARTIST_OFFER_FUNNEL_STAGES,
  buildArtistOfferFunnelReport,
  buildGoldenPathReport,
  canonicalOfferLandingPath,
  findStalledGoldenPathStages,
  GOLDEN_PATH_MIN_SAMPLE,
  GOLDEN_PATH_STAGES,
  isOfferLanding,
  isRecordedArtistOfferStage,
  landingPathname,
  percentile,
  stageForFunnelPath,
} from './artist-offer-funnel';

const t0 = new Date('2026-10-20T10:00:00.000Z');
const at = (seconds: number) => new Date(t0.getTime() + seconds * 1000);

describe('artist-offer funnel contract', () => {
  it('orders the seven stages with kebab-case stage-event ids', () => {
    expect(ARTIST_OFFER_FUNNEL_STAGES).toEqual([
      'visit',
      'pricing',
      'claim-start',
      'sign-in',
      'checkout',
      'paid',
      'profile-live',
    ]);
    for (const stage of ARTIST_OFFER_FUNNEL_STAGES) {
      expect(stage).toMatch(/^[a-z][a-z0-9-]*$/);
    }
  });

  it('only accepts producer-recorded stages; visit and sign-in are derived', () => {
    expect(isRecordedArtistOfferStage('paid')).toBe(true);
    expect(isRecordedArtistOfferStage('pending-verification')).toBe(true);
    expect(isRecordedArtistOfferStage('claim-verified')).toBe(true);
    expect(isRecordedArtistOfferStage('claim-rejected')).toBe(true);
    expect(isRecordedArtistOfferStage('visit')).toBe(false);
    expect(isRecordedArtistOfferStage('sign-in')).toBe(false);
    expect(isRecordedArtistOfferStage('anything')).toBe(false);
  });

  it('maps only the pricing page to a page-view stage', () => {
    expect(stageForFunnelPath('/pricing')).toBe('pricing');
    expect(stageForFunnelPath('/pricing/?ref=x')).toBe('pricing');
    expect(stageForFunnelPath('/pricing-old')).toBeNull();
    expect(stageForFunnelPath('/')).toBeNull();
    expect(stageForFunnelPath(null)).toBeNull();
  });

  it('computes nearest-rank percentiles', () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile([5], 95)).toBe(5);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 50)).toBe(5);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
  });

  it('reports counts, step conversion and p50/p95 timings', () => {
    const report = buildArtistOfferFunnelReport({
      start: t0,
      end: at(86_400),
      totalVisits: 10,
      timelines: [
        {
          visit: at(0),
          pricing: at(30),
          'claim-start': at(90),
          'sign-in': at(150),
          checkout: at(400),
          paid: at(460),
          'profile-live': at(470),
        },
        {
          visit: at(0),
          pricing: at(60),
          'claim-start': at(300),
          'sign-in': null,
        },
        // Clock skew (stage before its predecessor) is excluded from timing.
        { visit: at(100), pricing: at(50) },
        { visit: at(0), 'claim-start': at(20) },
      ],
    });

    const byStage = Object.fromEntries(
      report.stages.map(stage => [stage.stage, stage])
    );
    expect(report.scope).toBe('consented_first_party_journeys');
    expect(byStage.visit.journeys).toBe(10);
    expect(byStage.pricing).toMatchObject({
      journeys: 3,
      conversionFromPrevious: 0.3,
      conversionFromVisit: 0.3,
    });
    expect(byStage.pricing.fromPreviousSeconds).toEqual({
      samples: 2,
      p50: 30,
      p95: 60,
    });
    expect(byStage['claim-start'].journeys).toBe(3);
    expect(byStage.paid).toMatchObject({
      journeys: 1,
      conversionFromPrevious: 1,
      conversionFromVisit: 0.1,
    });
    expect(byStage.paid.fromPreviousSeconds.p50).toBe(60);
    expect(byStage['profile-live'].fromVisitSeconds).toEqual({
      samples: 1,
      p50: 470,
      p95: 470,
    });
  });

  it('returns null conversion with no visits instead of dividing by zero', () => {
    const report = buildArtistOfferFunnelReport({
      start: t0,
      end: at(1),
      totalVisits: 0,
      timelines: [],
    });
    expect(report.stages.every(stage => stage.journeys === 0)).toBe(true);
    expect(report.stages[1].conversionFromPrevious).toBeNull();
  });

  it('reports the paid → pending-verification branch off the linear funnel', () => {
    const report = buildArtistOfferFunnelReport({
      start: t0,
      end: at(86_400),
      totalVisits: 4,
      timelines: [
        { visit: at(0), paid: at(100), 'pending-verification': at(160) },
        { visit: at(0), paid: at(200) },
      ],
    });
    expect(report.stages.map(stage => stage.stage)).toEqual(
      ARTIST_OFFER_FUNNEL_STAGES
    );
    expect(report.branches[0]).toEqual({
      stage: 'pending-verification',
      from: 'paid',
      journeys: 1,
      conversionFromParent: 0.5,
      fromParentSeconds: { samples: 1, p50: 60, p95: 60 },
    });
  });

  it('reports operator decisions as branches off pending-verification', () => {
    const report = buildArtistOfferFunnelReport({
      start: t0,
      end: at(86_400),
      totalVisits: 3,
      timelines: [
        {
          visit: at(0),
          paid: at(100),
          'pending-verification': at(100),
          'claim-verified': at(3_700),
        },
        {
          visit: at(0),
          paid: at(100),
          'pending-verification': at(100),
          'claim-rejected': at(7_300),
        },
      ],
    });
    const byStage = Object.fromEntries(
      report.branches.map(branch => [branch.stage, branch])
    );
    expect(byStage['claim-verified']).toMatchObject({
      from: 'pending-verification',
      journeys: 1,
      conversionFromParent: 0.5,
      fromParentSeconds: { samples: 1, p50: 3_600, p95: 3_600 },
    });
  });

  it('normalizes stored landings, including full pixel URLs', () => {
    expect(landingPathname('https://jov.ie/pricing?utm=x')).toBe('/pricing');
    expect(landingPathname('/claim/?plan=pro')).toBe('/claim');
    expect(landingPathname('https://jov.ie')).toBe('/');
    expect(landingPathname(null)).toBe('/');
    expect(landingPathname('tim')).toBe('/tim');
    expect(landingPathname('/YOU')).toBe('/you');
  });

  it('counts only the offer front door and claim path as offer landings', () => {
    expect(isOfferLanding('/pricing')).toBe(true);
    expect(isOfferLanding('https://jov.ie/claim/start?spotify=x')).toBe(true);
    expect(isOfferLanding('/')).toBe(true);
    expect(isOfferLanding('/you')).toBe(true);
    expect(isOfferLanding('/u')).toBe(true);
    expect(isOfferLanding('/YOU?utm_source=ig')).toBe(true);
    expect(isOfferLanding('/U')).toBe(true);
    expect(canonicalOfferLandingPath('/you')).toBe('/claim');
    expect(canonicalOfferLandingPath('/U')).toBe('/claim');
    expect(canonicalOfferLandingPath('/claim')).toBe('/claim');
    expect(isOfferLanding('https://jov.ie/some-artist')).toBe(false);
    expect(isOfferLanding('/pricing-old')).toBe(false);
    expect(isOfferLanding('/x')).toBe(false);
    expect(isOfferLanding('/tim')).toBe(false);
  });

  it('passes diagnostics through and defaults them to empty', () => {
    const base = {
      start: new Date('2026-10-01T00:00:00Z'),
      end: new Date('2026-10-02T00:00:00Z'),
      totalVisits: 10,
      timelines: [],
    };
    expect(buildArtistOfferFunnelReport(base).diagnostics).toEqual({
      visitsByLanding: { offer: 0, other: 0 },
      stageEventsInWindow: {},
    });
    const diagnostics = {
      visitsByLanding: { offer: 2, other: 8 },
      stageEventsInWindow: { pricing: 3 },
    };
    expect(
      buildArtistOfferFunnelReport({ ...base, diagnostics }).diagnostics
    ).toEqual(diagnostics);
  });
});

describe('golden-path funnel', () => {
  it('keeps the stage order the product walks', () => {
    expect(GOLDEN_PATH_STAGES).toEqual([
      'visit',
      'start',
      'sign-in',
      'claimed',
      'upgrade-viewed',
      'checkout',
      'paid',
    ]);
  });

  it('maps /start and the upgrade card to page-view stages', () => {
    expect(stageForFunnelPath('/start')).toBe('start');
    expect(stageForFunnelPath('/start/?claim=1')).toBe('start');
    expect(stageForFunnelPath('/onboarding/checkout')).toBe('upgrade-viewed');
    expect(stageForFunnelPath('/starts')).toBeNull();
  });

  it('records the new stages from producers only', () => {
    for (const stage of [
      'claim-link-open',
      'start',
      'claimed',
      'upgrade-viewed',
    ]) {
      expect(isRecordedArtistOfferStage(stage)).toBe(true);
    }
  });

  it('reports the claim-link cohort against its own denominator', () => {
    const report = buildGoldenPathReport({
      totalVisits: 100,
      timelines: [
        { 'claim-link-open': at(0), start: at(5), claimed: at(65) },
        { 'claim-link-open': at(0), start: at(9) },
        { start: at(0), 'sign-in': at(30), claimed: at(90), paid: at(500) },
      ],
    });
    const all = report.cohorts.find(c => c.cohort === 'all');
    const link = report.cohorts.find(c => c.cohort === 'claim_link');
    expect(all?.entered).toBe(100);
    expect(link?.entered).toBe(2);
    const linkStart = link?.stages.find(s => s.stage === 'start');
    expect(linkStart?.journeys).toBe(2);
    expect(linkStart?.conversionFromPrevious).toBe(1);
    const linkClaimed = link?.stages.find(s => s.stage === 'claimed');
    expect(linkClaimed?.journeys).toBe(1);
    // sign-in was never recorded for the link cohort, so no step timing.
    expect(linkClaimed?.fromPreviousSeconds.samples).toBe(0);
    const allClaimed = all?.stages.find(s => s.stage === 'claimed');
    expect(allClaimed?.fromPreviousSeconds).toEqual({
      samples: 1,
      p50: 60,
      p95: 60,
    });
  });

  it('marks small cohorts underpowered instead of reading a rate as a win', () => {
    const report = buildGoldenPathReport({
      totalVisits: GOLDEN_PATH_MIN_SAMPLE - 1,
      timelines: [],
    });
    expect(report.cohorts.every(c => c.underpowered)).toBe(true);
    expect(report.uninstrumented).toContain('identity-resolved');
  });

  it('uses ordered checkout-to-paid journeys for conversion without losing paid arrivals', () => {
    const report = buildGoldenPathReport({
      totalVisits: 5,
      timelines: [
        { checkout: at(10), paid: at(16) },
        { checkout: at(10), paid: at(5) },
        { paid: at(17) },
        { paid: at(20) },
      ],
    });

    expect(
      report.cohorts[0]?.stages.find(stage => stage.stage === 'paid')
    ).toMatchObject({
      journeys: 4,
      conversionFromPrevious: 0.5,
      fromPreviousSeconds: { samples: 1, p50: 6, p95: 6 },
    });
  });

  it('rides along on the existing revenue report without changing it', () => {
    const report = buildArtistOfferFunnelReport({
      start: t0,
      end: at(3600),
      totalVisits: 10,
      timelines: [],
    });
    expect(report.schema).toBe('jovie-artist-offer-funnel/v1');
    expect(report.goldenPath?.schema).toBe('jovie-golden-path-funnel/v1');
  });
});

describe('golden-path weekly coverage invariant', () => {
  const now = new Date('2026-10-25T12:00:00.000Z');
  const recent = new Date('2026-10-24T12:00:00.000Z');
  const journeys = (count: number, stages: Record<string, Date>) =>
    Array.from({ length: count }, () => ({ ...stages }));

  it('flags a stage with upstream traffic and zero events this week', () => {
    // The sign-in stage read 0 while /start had real traffic.
    const stalled = findStalledGoldenPathStages({
      now,
      visitsLast7d: 500,
      timelines: journeys(GOLDEN_PATH_MIN_SAMPLE, { start: recent }),
    });
    expect(stalled).toContain('sign-in');
    expect(stalled).not.toContain('start');
  });

  it('flags start when visits have traffic but no /start views', () => {
    expect(
      findStalledGoldenPathStages({ now, visitsLast7d: 100, timelines: [] })
    ).toEqual(['start']);
  });

  it('stays quiet without upstream traffic or with fresh events', () => {
    expect(
      findStalledGoldenPathStages({ now, visitsLast7d: 5, timelines: [] })
    ).toEqual([]);
    const healthy = findStalledGoldenPathStages({
      now,
      visitsLast7d: 100,
      timelines: journeys(GOLDEN_PATH_MIN_SAMPLE, {
        start: recent,
        'sign-in': recent,
        claimed: recent,
        'upgrade-viewed': recent,
        checkout: recent,
        paid: recent,
      }),
    });
    expect(healthy).toEqual([]);
  });

  it('ignores events older than a week', () => {
    const old = new Date('2026-10-01T00:00:00.000Z');
    expect(
      findStalledGoldenPathStages({
        now,
        visitsLast7d: 0,
        timelines: journeys(GOLDEN_PATH_MIN_SAMPLE, {
          start: recent,
          'sign-in': old,
        }),
      })
    ).toContain('sign-in');
  });
});

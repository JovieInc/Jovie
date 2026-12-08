import { describe, expect, it } from 'vitest';
import { percentile } from '../../../../scripts/lib/stats.mjs';
import type { CorpusCaseDoc } from './corpus';
import {
  type CaseObservation,
  computeScorecard,
  entityMatches,
  evaluateGuardrails,
  type MetricValue,
  normalizeLabel,
  normalizeMetric,
  outcomeAcceptable,
} from './scorecard';

function observation(
  overrides: Omit<Partial<CaseObservation>, 'expect' | 'observed'> & {
    expect?: Partial<CorpusCaseDoc['expect']>;
    observed?: Partial<CaseObservation['observed']>;
  } = {}
): CaseObservation {
  const {
    expect: expectOverride,
    observed: observedOverride,
    ...rest
  } = overrides;
  const expect = {
    status: 'resolved',
    entity: { title: 'Signal Fire', artist: 'The Artist' },
    must_not_match: [],
    links_acceptable: ['spotify', 'deezer'],
    links_min: 1,
    ...expectOverride,
  } as CorpusCaseDoc['expect'];
  return {
    id: 'S1-0001',
    stratum: 'S1',
    release: 'USRC1',
    kind: 'track',
    expect,
    observed: {
      status: 'resolved',
      entity: {
        title: 'Signal Fire',
        artist: 'The Artist',
        isrc: 'USRC1',
        upc: null,
      },
      links: ['spotify', 'deezer'],
      providers: { spotify: 1, deezer: 1 },
      ...observedOverride,
    },
    contractOk: true,
    calls: 2,
    latencyMs: 200,
    depth: 2,
    bytes: 800,
    silentFailure: false,
    cacheHit: false,
    budgetWaitMs: 0,
    coalescedCalls: 0,
    rateLimitViolations: 0,
    ...rest,
  };
}

describe('label matching', () => {
  it('normalizes punctuation, case and ampersands', () => {
    expect(normalizeLabel('Guns N’ Roses')).toBe('guns n roses');
    expect(normalizeLabel('Simon & Garfunkel')).toBe('simon and garfunkel');
    expect(normalizeLabel('  Beyoncé ')).toBe('beyoncé');
  });

  it('matches on identifier first, then on name', () => {
    expect(
      entityMatches(
        { isrc: 'us-rc1-760-7839' },
        { title: 'x', artist: 'y', isrc: 'USRC17607839', upc: null }
      )
    ).toBe(true);
    expect(
      entityMatches(
        { upc: '005059460202801' },
        { title: 'x', artist: 'y', isrc: null, upc: '5059460202801' }
      )
    ).toBe(true);
    expect(
      entityMatches(
        { title: 'Creep (Live)', artist: 'Radiohead' },
        {
          title: 'Creep (Acoustic)',
          artist: 'Radiohead',
          isrc: null,
          upc: null,
        }
      )
    ).toBe(false);
  });
});

describe('metric normalization', () => {
  it('clamps a higher-is-better metric at 1.2 and scales below target', () => {
    const metric = (value: number): MetricValue => ({
      value,
      target: 0.9,
      direction: 'higher',
      measured: true,
    });
    expect(normalizeMetric(metric(0.45))).toBeCloseTo(0.5, 5);
    expect(normalizeMetric(metric(0.9))).toBeCloseTo(1, 5);
    expect(normalizeMetric(metric(10))).toBe(1.2);
  });

  it('treats a zero target as pass/fail and inverts lower-is-better metrics', () => {
    expect(
      normalizeMetric({
        value: 0,
        target: 0,
        direction: 'lower',
        measured: true,
      })
    ).toBe(1.2);
    expect(
      normalizeMetric({
        value: 1,
        target: 0,
        direction: 'lower',
        measured: true,
      })
    ).toBe(0);
    expect(
      normalizeMetric({
        value: 40,
        target: 80,
        direction: 'lower',
        measured: true,
      })
    ).toBe(1.2);
  });

  it('computes nearest-rank percentiles', () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile([10, 20, 30, 40], 50)).toBe(20);
    expect(percentile([10, 20, 30, 40], 95)).toBe(40);
  });
});

describe('outage acceptability', () => {
  it('never accepts a no_match as a clean error', () => {
    expect(outcomeAcceptable('no_match', ['clean_retryable_error'])).toBe(
      false
    );
    expect(outcomeAcceptable('upstream_error', ['clean_retryable_error'])).toBe(
      true
    );
    expect(outcomeAcceptable('resolved', ['resolved_same_result'])).toBe(true);
    expect(outcomeAcceptable('resolved', ['clean_retryable_error'])).toBe(
      false
    );
  });
});

describe('scorecard computation', () => {
  it('scores a clean corpus and reports partial pillars honestly', () => {
    const card = computeScorecard([observation()]);
    expect(card.metrics.A1?.value).toBe(1);
    // No trap cases: the rate is not measurable rather than zero.
    expect(card.metrics.A3?.value).toBeNull();
    expect(card.metrics.B3?.value).toBe(1);
    expect(card.metrics.C4?.measured).toBe(false);
    expect(card.metrics.D7?.measured).toBe(false);
    expect(card.guardrailsTripped).toEqual([]);
    expect(card.composite).not.toBeNull();
    expect(card.pillars.C.partial).toBe(true);
  });

  it('flags a false positive against must_not_match', () => {
    const card = computeScorecard([
      observation({
        expect: {
          must_not_match: [{ title: 'Creep (Live at Glastonbury)' }],
        },
        observed: {
          status: 'resolved',
          entity: {
            title: 'Creep (Live at Glastonbury)',
            artist: 'Radiohead',
            isrc: null,
            upc: null,
          },
          links: ['spotify'],
          providers: { spotify: 1 },
        },
      }),
    ]);
    expect(card.metrics.A3?.value).toBe(1);
    expect(card.guardrailsTripped).toContain('A3');
  });

  it('scores abstention on an unambiguous case as over-abstention', () => {
    const card = computeScorecard([
      observation({
        observed: {
          status: 'ambiguous',
          entity: { title: null, artist: null, isrc: null, upc: null },
          links: [],
          providers: {},
        },
      }),
    ]);
    expect(card.metrics.A5?.value).toBe(1);
    expect(card.metrics.A6?.value).toBe(0);
    expect(card.guardrailsTripped).toContain('A6');
  });

  it('counts a silent outage failure and trips B5', () => {
    const card = computeScorecard([
      observation({
        expect: {
          status: 'resolved',
          outage: {
            provider: 'apple',
            failure: '429',
            acceptable: ['clean_retryable_error'],
          },
        },
        silentFailure: true,
      }),
    ]);
    expect(card.metrics.B5?.value).toBe(1);
    expect(card.metrics.B4?.value).toBe(0);
    expect(card.guardrailsTripped).toContain('B5');
  });

  it('trips the per-stratum guardrail against a baseline', () => {
    const baseline = computeScorecard([observation()]);
    const worse = computeScorecard(
      [
        observation(),
        observation({
          id: 'S1-0002',
          expect: { entity: { title: 'Other' } },
        }),
      ],
      { baseline }
    );
    expect(worse.strata.S1?.A1.value).toBe(0.5);
    const guardrail = worse.guardrails.find(entry => entry.id === 'stratum:S1');
    expect(guardrail?.tripped).toBe(true);
  });

  it('evaluates guardrails directly', () => {
    const metric = (value: number | null): MetricValue => ({
      value,
      target: 0,
      direction: 'lower',
      measured: value !== null,
    });
    const results = evaluateGuardrails({
      metrics: {
        A3: metric(0.02),
        B5: metric(0),
        B3: metric(0.99),
        D5: metric(1),
        A6: metric(0.8),
      },
    });
    expect(results.map(entry => entry.id)).toEqual([
      'A3',
      'B5',
      'B3',
      'D5',
      'A6',
    ]);
    expect(
      results.filter(entry => entry.tripped).map(entry => entry.id)
    ).toEqual(['A3', 'B3', 'D5', 'A6']);
  });
});

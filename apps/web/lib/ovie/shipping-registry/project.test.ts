import { describe, expect, it } from 'vitest';
import {
  CLEAN_MERGES_NOT_LANDED,
  KNOWN_REPAIR_HOLD,
  VERIFIED_CLEAN_SAMPLE_REASON,
} from './clean-merges';
import { projectShippingRegistry } from './project';

const NOW = '2026-12-31T02:20:00.000Z';

const lanes = {
  at: '2026-12-31T02:13:11.000Z',
  mergeThroughput: {
    mergedPerHour: 6,
    observedAt: 1798683137.3858864,
  },
  slo: {
    at: '2026-12-30T15:38:17.806Z',
    freshness: {
      collection: { status: 'partial', unavailable: ['queue-ejection-ledger'] },
    },
    throughput: { mergesPerDay: 93.57142857142857 },
    ciGateTiming: {
      collectedAt: '2026-12-30T15:21:34.945Z',
      cohorts: {
        pull_request: { p50: null, outcomes: { failure: 31 } },
        merge_group: { p50: 569, outcomes: { failure: 2 } },
      },
    },
    stages: {
      at: '2026-12-30T15:38:17.806Z',
      endToEnd7d: {
        'shipping:pr-open->merged': { p50: 4248, n: 656 },
      },
    },
  },
  prs: {
    open: 49,
    red: 16,
    staleOtherDrafts: 6,
    staleAgentDrafts: 3,
  },
  ownership: { ownerless: 820, at: 1798683129.2962723 },
  oldest_prs: [{ pr: 29489, reason: 'hold:fix-exhausted' }],
};

function field(view: ReturnType<typeof projectShippingRegistry>, id: string) {
  const found = view.sections
    .flatMap(section => section.fields)
    .find(item => item.id === id);
  if (!found) throw new Error(id);
  return found;
}

describe('projectShippingRegistry', () => {
  const view = projectShippingRegistry({
    nowIso: NOW,
    lanes,
    lanesReadAt: NOW,
    liveBuildId: 'e772513',
    liveReadAt: NOW,
    mainSha: 'b6f966a105a2a514a0ffef23678c7000867727b6',
    mainReadAt: NOW,
    cleanMergesReport: null,
    cleanMergesLanded: false,
  });

  it('shows both merge windows and keeps verified clean unknown', () => {
    expect(field(view, 'merges-per-hour-1h')).toMatchObject({
      value: '6',
      state: 'measured',
    });
    expect(JSON.stringify(field(view, 'merges-per-hour-1h'))).toContain(
      'trailing 1 hour'
    );
    expect(field(view, 'merges-per-hour-7d')).toMatchObject({
      value: '3.899',
      state: 'stale',
    });
    expect(JSON.stringify(field(view, 'merges-per-hour-7d'))).toContain(
      'trailing 7 days, shown per hour'
    );
    expect(field(view, 'clean-rate-h24')).toMatchObject({
      value: null,
      state: 'unknown',
      reason: CLEAN_MERGES_NOT_LANDED,
    });
    expect(JSON.stringify(field(view, 'clean-rate-h24'))).toContain(
      VERIFIED_CLEAN_SAMPLE_REASON
    );
    expect(field(view, 'clean-h24-reviewCoverage')).toMatchObject({
      value: null,
      state: 'unknown',
      reason: CLEAN_MERGES_NOT_LANDED,
    });
    expect(field(view, 'clean-rate-d7').reason).toBe(CLEAN_MERGES_NOT_LANDED);
    expect(field(view, 'clean-d7-reviewCoverage').reason).toBe(
      CLEAN_MERGES_NOT_LANDED
    );
    expect(field(view, 'first-try-queue-proxy').value).toBeNull();
    expect(field(view, 'factory-failure-events').state).toBe('unknown');
  });

  it('keeps an unmeasured CI p50 unknown and stale SLO counts stale', () => {
    expect(field(view, 'ci-p50-pr')).toMatchObject({
      value: null,
      state: 'unknown',
    });
    expect(field(view, 'ci-p50-merge-group')).toMatchObject({
      value: '569s',
      state: 'stale',
    });
    expect(field(view, 'gate-failures-pr').state).toBe('stale');
    expect(field(view, 'open-prs').value).toBe('49');
    expect(field(view, 'live-build').value).toBe('e772513');
    expect(field(view, 'intended-build').value).toBe(
      'b6f966a105a2a514a0ffef23678c7000867727b6'
    );
  });

  it('does not turn a missing gist into zero', () => {
    const missing = projectShippingRegistry({
      nowIso: NOW,
      lanes: null,
      lanesReadAt: null,
      liveBuildId: null,
      liveReadAt: null,
      mainSha: null,
      mainReadAt: null,
      cleanMergesReport: null,
      cleanMergesLanded: false,
    });
    expect(field(missing, 'merges-per-hour-1h').value).toBeNull();
    expect(field(missing, 'open-prs').state).toBe('unknown');
    expect(field(missing, 'live-build').value).toBeNull();
  });

  it('keeps a null cleanRate unknown and hides knownNotClean', () => {
    const landed = projectShippingRegistry({
      nowIso: NOW,
      lanes,
      lanesReadAt: NOW,
      liveBuildId: 'e772513',
      liveReadAt: NOW,
      mainSha: 'b6f966a105a2a514a0ffef23678c7000867727b6',
      mainReadAt: NOW,
      cleanMergesLanded: true,
      cleanMergesReport: {
        schema: 'jovie-clean-merges/v1',
        generatedAt: NOW,
        windowHours: { h24: 24, d7: 168 },
        fixForwardWindowHours: 72,
        cleanRatePolicy: {
          minReviewCoverageForCleanRate: 0.05,
          minReviewedForCleanRate: 25,
        },
        h24: {
          merges: 45,
          pending: 10,
          matured: 35,
          reviewed: 0,
          reviewCoverage: 0,
          clean: 0,
          knownNotClean: 13,
          possibleNotClean: 2,
          unreviewed: 35,
          withoutPostMergeReview: 35,
          commentsUnavailable: 0,
          unverified: 35,
          mergesPerHour: 1.875,
          cleanRate: null,
          cleanRateReason: 'no-post-merge-reviews',
          cleanMergesPerHour: null,
          cleanRateAmongMatured: null,
        },
        d7: {
          merges: 200,
          reviewed: 4,
          matured: 180,
          reviewCoverage: 0.0222,
          cleanRate: null,
          cleanRateReason: 'review-coverage-too-low',
          knownNotClean: 13,
        },
        repairAudit: {
          repairCandidateFixPrs: 8,
          bodiesReadOnCandidates: 5,
          bodiesUnreadOnCandidates: 3,
          coverageComplete: false,
          knownRepairConfirmedOrigins: { atLeast: 8 },
          knownRepairPossibleOrigins: { exact: 2 },
          fixForwardEvidenceUnavailableOrigins: 3,
        },
        verdicts: [
          {
            verdict: 'unclean',
            reason: 'fix-forward',
            possibleFixForward: false,
            hasQualifyingReview: true,
            mature: true,
            maturesAt: NOW,
          },
          {
            verdict: 'unverified',
            reason: 'fix-forward-evidence-unavailable',
            possibleFixForward: true,
            hasQualifyingReview: false,
            mature: true,
            maturesAt: NOW,
          },
        ],
      },
    });
    expect(field(landed, 'clean-rate-h24')).toMatchObject({
      value: null,
      state: 'unknown',
      reason: 'no-post-merge-reviews',
    });
    expect(field(landed, 'clean-rate-h24').value).not.toBe('0%');
    expect(field(landed, 'clean-rate-h24').value).not.toBe('100%');
    expect(field(landed, 'clean-h24-reviewCoverage').value).toBe('0');
    expect(field(landed, 'clean-rate-d7').reason).toBe(
      'review-coverage-too-low'
    );
    expect(field(landed, 'clean-d7-reviewCoverage').value).toBe('0.0222');
    expect(field(landed, 'clean-merges-per-hour-h24').reason).toBe(
      'no-post-merge-reviews'
    );
    expect(field(landed, 'clean-h24-known-repairs')).toMatchObject({
      value: null,
      reason: KNOWN_REPAIR_HOLD,
    });
    expect(field(landed, 'clean-h24-possibleNotClean').value).toBe('2');
    expect(field(landed, 'clean-h24-merges').value).toBe('45');
    expect(
      field(landed, 'clean-repair-knownRepairConfirmedOrigins').value
    ).toBe('at least 8');
    expect(field(landed, 'clean-repair-knownRepairPossibleOrigins').value).toBe(
      '2'
    );
    expect(field(landed, 'clean-repair-coverageComplete').value).toBe('false');
    expect(field(landed, 'clean-verdict-fix-forward').value).toBe('1');
    expect(field(landed, 'clean-verdict-evidence-unavailable').value).toBe('1');
    expect(field(landed, 'clean-verdict-matures-at').value).toBe(NOW);
    expect(JSON.stringify(landed)).not.toContain('"knownNotClean"');
    expect(
      landed.sections
        .flatMap(section => section.fields)
        .some(item => item.value === '13')
    ).toBe(false);
  });

  it('shows a missing report as not landed yet, and a failed read as unknown', () => {
    const missing = projectShippingRegistry({
      nowIso: NOW,
      lanes,
      lanesReadAt: NOW,
      liveBuildId: 'e772513',
      liveReadAt: NOW,
      mainSha: 'b6f966a105a2a514a0ffef23678c7000867727b6',
      mainReadAt: NOW,
      cleanMergesReport: null,
      cleanMergesLanded: false,
    });
    expect(field(missing, 'clean-rate-h24')).toMatchObject({
      value: null,
      state: 'unknown',
      reason: CLEAN_MERGES_NOT_LANDED,
    });

    const failed = projectShippingRegistry({
      nowIso: NOW,
      lanes,
      lanesReadAt: NOW,
      liveBuildId: 'e772513',
      liveReadAt: NOW,
      mainSha: 'b6f966a105a2a514a0ffef23678c7000867727b6',
      mainReadAt: NOW,
      cleanMergesReport: null,
      cleanMergesLanded: false,
      cleanMergesReadFailed: true,
    });
    expect(field(failed, 'clean-rate-h24')).toMatchObject({
      value: null,
      state: 'unknown',
      reason: 'clean-merge report could not be read',
    });

    const matured = projectShippingRegistry({
      nowIso: NOW,
      lanes,
      lanesReadAt: NOW,
      liveBuildId: 'e772513',
      liveReadAt: NOW,
      mainSha: 'b6f966a105a2a514a0ffef23678c7000867727b6',
      mainReadAt: NOW,
      cleanMergesLanded: true,
      cleanMergesReport: {
        schema: 'jovie-clean-merges/v1',
        generatedAt: NOW,
        h24: {
          merges: 0,
          pending: 0,
          matured: 0,
          reviewed: 0,
          reviewCoverage: 0,
          clean: 0,
          knownNotClean: 0,
          unreviewed: 0,
          commentsUnavailable: 0,
          cleanRate: null,
          cleanRateReason: 'no-matured-merges',
          cleanMergesPerHour: null,
        },
        d7: null,
      },
    });
    expect(field(matured, 'clean-rate-h24').reason).toBe('no-matured-merges');
    expect(field(matured, 'clean-rate-d7').reason).toBe('cleanRate is empty');
    expect(field(matured, 'clean-repair-repairCandidateFixPrs')).toMatchObject({
      value: null,
      state: 'unknown',
    });

    const placeholder = projectShippingRegistry({
      nowIso: NOW,
      lanes,
      lanesReadAt: NOW,
      liveBuildId: 'e772513',
      liveReadAt: NOW,
      mainSha: 'b6f966a105a2a514a0ffef23678c7000867727b6',
      mainReadAt: NOW,
      cleanMergesLanded: true,
      cleanMergesReport: {
        schema: 'jovie-clean-merges/v1',
        generatedAt: null,
        h24: null,
        d7: null,
        verdicts: [],
      },
    });
    expect(field(placeholder, 'clean-rate-h24')).toMatchObject({
      value: null,
      state: 'unknown',
      reason: 'cleanRate is empty',
    });
    expect(field(placeholder, 'clean-rate-h24').value).not.toBe('0%');
    expect(field(placeholder, 'clean-rate-h24').value).not.toBe('100%');
    expect(field(placeholder, 'clean-h24-reviewCoverage')).toMatchObject({
      value: null,
      state: 'unknown',
    });
    expect(
      field(placeholder, 'clean-repair-knownRepairConfirmedOrigins')
    ).toMatchObject({
      value: null,
      state: 'unknown',
    });
    expect(field(placeholder, 'clean-verdict-matures-at')).toMatchObject({
      value: null,
      state: 'unknown',
    });
  });
});

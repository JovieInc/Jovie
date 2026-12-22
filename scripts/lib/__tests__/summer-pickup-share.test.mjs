import { describe, expect, it } from 'vitest';
import {
  buildProvenShippedCohort,
  canonicalPrKey,
  summarizeSummerPickupShare,
} from '../summer-pickup-share.mjs';

const NOW = Date.parse('2026-12-08T12:00:00Z');

describe('canonicalPrKey', () => {
  it('normalizes canonical owner/repo#number keys', () => {
    expect(canonicalPrKey('JovieInc/Jovie#42')).toBe('JovieInc/Jovie#42');
    expect(canonicalPrKey({ repository: 'JovieInc/Jovie', prNumber: 7 })).toBe(
      'JovieInc/Jovie#7'
    );
  });
});

describe('buildProvenShippedCohort', () => {
  it('rejects Blob uploadedAt as production proof', () => {
    const mergedAt = new Date(NOW - 86_400_000).toISOString();
    const { provenByPr, unprovenProductionCount } = buildProvenShippedCohort({
      mergedPrs: [
        {
          repository: 'JovieInc/Jovie',
          prNumber: 1,
          mergedAt,
          mergeCommitSha: 'abc1234567890',
        },
      ],
      releaseGenerations: [
        {
          sha: 'abc1234567890',
          verifiedAt: mergedAt,
          timestampSource: 'blob_uploaded_at',
        },
      ],
      sinceMs: NOW - 7 * 86_400_000,
      nowMs: NOW,
    });
    expect(provenByPr.size).toBe(0);
    expect(unprovenProductionCount).toBe(1);
  });
});

describe('summarizeSummerPickupShare', () => {
  const mergedAt = new Date(NOW - 86_400_000).toISOString();
  const mergeSha = 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef';
  const prodSha = mergeSha;

  const baseInputs = {
    mergedPrs: [
      {
        repository: 'JovieInc/Jovie',
        prNumber: 100,
        mergedAt,
        mergeCommitSha: mergeSha,
        headSha: mergeSha,
      },
    ],
    releaseGenerations: [
      {
        sha: prodSha,
        prodSha,
        verifiedAt: mergedAt,
        timestampSource: 'controller',
      },
    ],
    stageSources: {
      'summer-stage-feed': { ok: true, partial: false },
      'github-pr': { ok: true },
      'github-controller': { ok: true },
    },
    feedMeta: {
      observedAt: mergedAt,
      complete: true,
      readErrors: 0,
    },
    nowMs: NOW,
    windowDays: 7,
  };

  it('returns null share (not 0) when sources are incomplete', () => {
    const summary = summarizeSummerPickupShare({
      ...baseInputs,
      stageSources: {
        ...baseInputs.stageSources,
        'summer-stage-feed': { ok: true, partial: true },
      },
      feedMeta: { complete: false, readErrors: 1, observedAt: mergedAt },
    });
    expect(summary.share).toBeNull();
    expect(summary.scoreboard.reprioritizeTeam).toBe(false);
    expect(summary.scoreboard.status).toBe('measurement_gap');
  });

  it('counts one PR when two WorkOrder episodes exist', () => {
    const summary = summarizeSummerPickupShare({
      ...baseInputs,
      pickupEvents: [
        {
          entityType: 'summer-pickup',
          entityId: 'JovieInc/Jovie#100',
          stage: 'admitted',
          outcome: 'advanced',
          sourceReceipt: 'receipt://admit/1',
          proof: {
            prKey: 'JovieInc/Jovie#100',
            episodeId: 'ep-1',
            humanGate: 'none',
            mergeSha,
            prodSha,
            headSha: mergeSha,
            sourceReceipt: 'receipt://admit/1',
          },
        },
        {
          entityType: 'summer-pickup',
          entityId: 'JovieInc/Jovie#100',
          stage: 'worker-accepted',
          outcome: 'completed',
          sourceReceipt: 'receipt://worker/1',
          proof: {
            prKey: 'JovieInc/Jovie#100',
            episodeId: 'ep-2',
            humanGate: 'none',
            workerAcceptedAt: mergedAt,
            mergeSha,
            prodSha,
            headSha: mergeSha,
          },
        },
        {
          entityType: 'summer-pickup',
          entityId: 'JovieInc/Jovie#100',
          stage: 'served',
          outcome: 'completed',
          sourceReceipt: 'receipt://served/1',
          proof: {
            prKey: 'JovieInc/Jovie#100',
            episodeId: 'ep-2',
            humanGate: 'none',
            mergeSha,
            prodSha,
            headSha: mergeSha,
          },
        },
      ],
    });
    expect(summary.provenShippedCount).toBe(1);
    expect(summary.humanFreeCount).toBe(1);
    expect(summary.share).toBe(1);
  });
});

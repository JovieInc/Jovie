import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validateFactoryFailure } from '../factory-failure-event.mjs';
import {
  countGreenEnrollEligible,
  isGreenEnrollEligible,
} from '../factory-green-enroll-eligible.mjs';
import {
  AUTOMATION_STALE_FINGERPRINT_PREFIX,
  buildAutomationStaleStallEvents,
  buildEnqueueGuardEvents,
  buildParkedGreenStallEvents,
  buildQueueFreezeStallEvent,
  PARKED_GREEN_MAX_DWELL_MS,
  parkedGreenStallReason,
  QUEUE_FREEZE_STALL_FINGERPRINT,
  staleAutomationRows,
} from '../factory-silent-stall-guards.mjs';

const nowMs = Date.parse('2027-01-02T12:00:00.000Z');
const link = 'https://github.com/JovieInc/Jovie/actions/runs/99';

describe('queue freeze stall guard', () => {
  it('emits when freeze is on and eligible greens exist', () => {
    const event = buildQueueFreezeStallEvent({
      queueFreeze: '1',
      eligibleGreenCount: 2,
      link,
    });
    assert.ok(event);
    assert.equal(event.fingerprint, QUEUE_FREEZE_STALL_FINGERPRINT);
    assert.equal(validateFactoryFailure(event).length, 0);
  });

  it('stays quiet when freeze is off or no eligible greens', () => {
    assert.equal(
      buildQueueFreezeStallEvent({
        queueFreeze: '0',
        eligibleGreenCount: 3,
        link,
      }),
      null
    );
    assert.equal(
      buildQueueFreezeStallEvent({
        queueFreeze: '1',
        eligibleGreenCount: 0,
        link,
      }),
      null
    );
  });
});

describe('parked green stall guard', () => {
  const parkBody = 'Work.\n\n<!-- jovie-auto-ready: park -->\n';

  it('flags CLEAN ready PRs parked past 48h without stop holds', () => {
    const dwellStart = nowMs - PARKED_GREEN_MAX_DWELL_MS - 60_000;
    const events = buildParkedGreenStallEvents({
      prs: [
        {
          number: 42,
          isDraft: false,
          isInMergeQueue: false,
          mergeStateStatus: 'CLEAN',
          body: parkBody,
          updatedAt: new Date(dwellStart).toISOString(),
          labels: { nodes: [], pageInfo: { hasNextPage: false } },
        },
      ],
      greenAtByNumber: new Map([[42, dwellStart]]),
      nowMs,
      link,
    });
    assert.equal(events.length, 1);
    assert.match(events[0].fingerprint, /factory-stall-parked-green-pr-42/);
    assert.equal(validateFactoryFailure(events[0]).length, 0);
  });

  it('respects explicit stop holds and non-CLEAN heads', () => {
    assert.equal(
      parkedGreenStallReason({
        pr: {
          isDraft: false,
          mergeStateStatus: 'CLEAN',
          body: parkBody,
          labels: {
            nodes: [{ name: 'hold' }],
            pageInfo: { hasNextPage: false },
          },
        },
        greenAtMs: nowMs - PARKED_GREEN_MAX_DWELL_MS - 1,
        nowMs,
      }),
      null
    );
    assert.equal(
      parkedGreenStallReason({
        pr: {
          isDraft: false,
          mergeStateStatus: 'BEHIND',
          body: parkBody,
          labels: { nodes: [], pageInfo: { hasNextPage: false } },
        },
        nowMs,
      }),
      null
    );
  });
});

describe('green enroll eligibility mirror', () => {
  it('matches enroll admissible PRs and excludes park markers', () => {
    const eligible = {
      state: 'OPEN',
      baseRefName: 'main',
      isDraft: false,
      isInMergeQueue: false,
      isCrossRepository: false,
      mergeStateStatus: 'CLEAN',
      body: 'Ship',
      labels: { nodes: [], pageInfo: { hasNextPage: false } },
    };
    assert.ok(isGreenEnrollEligible(eligible));
    assert.equal(
      countGreenEnrollEligible([
        eligible,
        { ...eligible, body: '<!-- jovie-auto-ready: park -->' },
      ]),
      1
    );
  });
});

describe('automation registry stale guard', () => {
  it('builds factory failures for stale rows but not quota deferrals', () => {
    const report = {
      results: [
        {
          id: 'github:jovie:cost-anomaly-gate',
          status: 'stale',
          critical: true,
          owner: 'gem',
          ageMinutes: 90,
          budgetMinutes: 60,
          reason: 'silent-for-90m-over-60m',
        },
        {
          id: 'derived:jovie:production-promotion',
          status: 'unknown',
          reason: 'github-quota-deferred',
        },
      ],
    };
    assert.equal(staleAutomationRows(report).length, 1);
    const events = buildAutomationStaleStallEvents(report, { link });
    assert.equal(events.length, 1);
    assert.equal(
      events[0].fingerprint,
      `${AUTOMATION_STALE_FINGERPRINT_PREFIX}github:jovie:cost-anomaly-gate`
    );
  });
});

describe('combined enqueue guard events', () => {
  it('returns freeze and parked events together', () => {
    const events = buildEnqueueGuardEvents({
      queueFreeze: '1',
      greenAtByNumber: new Map(),
      prs: [
        {
          number: 1,
          state: 'OPEN',
          baseRefName: 'main',
          isDraft: false,
          isInMergeQueue: false,
          isCrossRepository: false,
          mergeStateStatus: 'CLEAN',
          body: 'ok',
          labels: { nodes: [], pageInfo: { hasNextPage: false } },
        },
      ],
      nowMs,
      link,
      firstSeen: new Date(nowMs).toISOString(),
    });
    assert.equal(events.length, 1);
    assert.equal(events[0].fingerprint, QUEUE_FREEZE_STALL_FINGERPRINT);
  });
});

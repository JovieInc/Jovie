import { describe, expect, it } from 'vitest';
import { reenrollmentDisposition } from '../../merge-group-failure-hold.mjs';
import {
  automaticEjectionReenrollment,
  countAutomaticQueueRemovals,
  isAutomaticQueueRemoval,
} from '../merge-queue-ejection-reenrollment.mjs';

describe('automatic queue ejection re-enrollment', () => {
  const headCommittedAt = '2026-12-12T07:25:05Z';
  const removal = (createdAt, reason) => ({
    __typename: 'RemovedFromMergeQueueEvent',
    createdAt,
    reason,
  });
  const timeout = removal('2026-12-12T09:13:39Z', 'checks_timed_out');
  const admission = {
    repository: 'JovieInc/Jovie',
    prNumber: 29069,
    headSha: '331699405b1f416bf60a84ca0c81becdf71e7611',
    headCommittedAt,
    lastRemoval: timeout.createdAt,
    lastRemovalReason: timeout.reason,
    autoMergeEnabled: false,
    statuses: [],
    failure: { action: 'allow', reason: 'no-revision-failure', failures: [] },
    now: Date.parse('2026-12-12T10:00:00Z'),
  };
  const retry = {
    removedUnchangedHead: true,
    automaticRemoval: isAutomaticQueueRemoval(timeout),
    humanDequeued: false,
    failureBeforeReenroll: admission.failure.action,
    failure: reenrollmentDisposition(admission),
    automaticRemovalsOnHead: 2,
    maxRemovals: 3,
    lastRemoval: timeout.createdAt,
    dwellMs: 300_000,
    now: admission.now,
  };

  it('charges native timeouts but keeps the mixed #29069 history held without intent', () => {
    const history = [
      removal('2026-12-12T07:22:00Z', 'failed_checks'),
      removal('2026-12-12T08:28:00Z', 'failed_checks'),
      timeout,
    ];
    const count = countAutomaticQueueRemovals(history, headCommittedAt);
    expect(count).toBe(2);
    expect(retry.failure).toMatchObject({
      action: 'block',
      reason: 'removed-without-recovery-intent',
    });
    expect(
      automaticEjectionReenrollment({
        ...retry,
        automaticRemovalsOnHead: count,
      })
    ).toBe(false);
    expect(
      countAutomaticQueueRemovals(
        [
          { ...timeout, __typename: 'LabeledEvent' },
          { ...timeout, reason: 'manual' },
          { ...timeout, reason: 'unknown' },
          { ...timeout, reason: 'CHECKS_TIMED_OUT' },
        ],
        headCommittedAt
      )
    ).toBe(1);
  });

  it('keeps timeout-only recovery on the existing trusted intent path', () => {
    const intent = { ...admission, autoMergeEnabled: true };
    const failure = reenrollmentDisposition(intent);
    expect(failure.reason).toBe('no-current-admission-recovery');
    expect(
      automaticEjectionReenrollment({
        ...retry,
        failure,
        automaticRemovalsOnHead: 1,
      })
    ).toBe(false);
    const recovery = {
      context: 'jovie-queue-admission-recovery/v1',
      state: 'success',
      creator: { type: 'Bot', login: 'jovie-bot[bot]' },
      description: `pr=29069;run=123;try=1;at=${Date.parse('2026-12-12T09:14:00Z')}`,
      target_url: 'https://github.com/JovieInc/Jovie/actions/runs/123',
    };
    expect(
      reenrollmentDisposition({ ...intent, statuses: [recovery] })
    ).toMatchObject({
      action: 'retry-once',
      reason: 'bounded-admission-recovery',
    });
  });

  it('preserves dwell, cap, head and hold checks for an otherwise eligible ejection', () => {
    const eligible = {
      ...retry,
      automaticRemoval: isAutomaticQueueRemoval({ reason: 'failed_checks' }),
    };
    expect(automaticEjectionReenrollment(eligible)).toBe(true);
    for (const deny of [
      { removedUnchangedHead: false },
      { failureBeforeReenroll: 'block' },
      { failure: { action: 'block', reason: 'source-failure' } },
      { failure: { action: 'block', reason: 'unknown' } },
      { now: Date.parse(timeout.createdAt) + retry.dwellMs - 1 },
      { automaticRemovalsOnHead: 3 },
    ])
      expect(automaticEjectionReenrollment({ ...eligible, ...deny })).toBe(
        false
      );
  });

  it('does not let a human dequeue consume the bot ejection retry budget', () => {
    const removals = [
      {
        __typename: 'RemovedFromMergeQueueEvent',
        createdAt: '2026-12-11T05:19:57Z',
        reason: 'manual',
        actor: { __typename: 'Bot', login: 'capy-ai' },
      },
      {
        __typename: 'RemovedFromMergeQueueEvent',
        createdAt: '2026-12-11T05:30:16Z',
        reason: 'manual',
        actor: { __typename: 'User', login: 'itstimwhite' },
      },
      {
        __typename: 'RemovedFromMergeQueueEvent',
        createdAt: '2026-12-11T05:50:34Z',
        reason: 'manual',
        actor: { __typename: 'Bot', login: 'jovie-bot' },
      },
    ];
    const automaticRemovals = countAutomaticQueueRemovals(
      removals,
      '2026-12-11T04:00:00Z'
    );
    expect(automaticRemovals).toBe(2);
    expect(automaticRemovals).toBeLessThan(3);
    expect(isAutomaticQueueRemoval(removals[1])).toBe(false);
    expect(isAutomaticQueueRemoval(removals[2])).toBe(true);
    const reenrollment = {
      removedUnchangedHead: true,
      automaticRemoval: isAutomaticQueueRemoval(removals[2]),
      humanDequeued: false,
      failureBeforeReenroll: 'allow',
      failure: { action: 'block', reason: 'removed-without-recovery-intent' },
      automaticRemovalsOnHead: automaticRemovals,
      maxRemovals: 3,
      lastRemoval: removals[2].createdAt,
      dwellMs: 5 * 60 * 1000,
      now: Date.parse('2026-12-11T06:00:00Z'),
    };
    expect(automaticEjectionReenrollment(reenrollment)).toBe(true);
    expect(
      automaticEjectionReenrollment({ ...reenrollment, humanDequeued: true })
    ).toBe(false);
    expect(
      automaticEjectionReenrollment({
        ...reenrollment,
        automaticRemovalsOnHead: 3,
      })
    ).toBe(false);
    expect(countAutomaticQueueRemovals(removals, '2026-12-11T05:35:00Z')).toBe(
      1
    );
  });
});

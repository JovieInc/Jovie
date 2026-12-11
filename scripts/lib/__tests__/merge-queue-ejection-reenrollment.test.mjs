import { describe, expect, it } from 'vitest';
import {
  automaticEjectionReenrollment,
  countAutomaticQueueRemovals,
  isAutomaticQueueRemoval,
} from '../merge-queue-ejection-reenrollment.mjs';

describe('automatic queue ejection re-enrollment', () => {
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

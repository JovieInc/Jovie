import { describe, expect, it } from 'vitest';
import {
  evaluateMainMergeQueueWriterGuard,
  MERGE_QUEUE_WRITER_ACTOR,
} from '../main-merge-queue-writer-guard.mjs';

describe('main merge queue writer guard (JOV-18432)', () => {
  it('skips non-main push events', () => {
    expect(
      evaluateMainMergeQueueWriterGuard({
        eventName: 'pull_request',
        ref: 'refs/heads/main',
        pushActor: 'jovie-bot[bot]',
      }).skipped
    ).toBe(true);
  });

  it('accepts merge-queue bot pushes', () => {
    const result = evaluateMainMergeQueueWriterGuard({
      eventName: 'push',
      ref: 'refs/heads/main',
      pushActor: MERGE_QUEUE_WRITER_ACTOR,
    });
    expect(result.ok).toBe(true);
    expect(result.reason).toBe('merge-queue-bot-push');
  });

  it('accepts proven merge-group landings when the actor differs', () => {
    const result = evaluateMainMergeQueueWriterGuard({
      eventName: 'push',
      ref: 'refs/heads/main',
      pushActor: 'itstimwhite',
      queueProven: true,
    });
    expect(result.ok).toBe(true);
    expect(result.reason).toBe('exact-merge-group-proof');
  });

  it('rejects direct main writers without merge-group proof', () => {
    const result = evaluateMainMergeQueueWriterGuard({
      eventName: 'push',
      ref: 'refs/heads/main',
      pushActor: 'jovie-bot[bot]',
      queueProven: false,
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('main-commit-without-merge-queue');
  });
});

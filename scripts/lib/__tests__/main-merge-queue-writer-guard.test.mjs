import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  evaluateMainMergeQueueWriterGuard,
  MERGE_QUEUE_WRITER_ACTOR,
} from '../main-merge-queue-writer-guard.mjs';

describe('main merge queue writer guard (JOV-18432)', () => {
  it('skips non-main push events', () => {
    assert.equal(
      evaluateMainMergeQueueWriterGuard({
        eventName: 'pull_request',
        ref: 'refs/heads/main',
        pushActor: 'jovie-bot[bot]',
      }).skipped,
      true
    );
  });

  it('accepts merge-queue bot pushes', () => {
    const result = evaluateMainMergeQueueWriterGuard({
      eventName: 'push',
      ref: 'refs/heads/main',
      pushActor: MERGE_QUEUE_WRITER_ACTOR,
    });
    assert.equal(result.ok, true);
    assert.equal(result.reason, 'merge-queue-bot-push');
  });

  it('accepts proven merge-group landings when the actor differs', () => {
    const result = evaluateMainMergeQueueWriterGuard({
      eventName: 'push',
      ref: 'refs/heads/main',
      pushActor: 'itstimwhite',
      queueProven: true,
    });
    assert.equal(result.ok, true);
    assert.equal(result.reason, 'exact-merge-group-proof');
  });

  it('rejects direct main writers without merge-group proof', () => {
    const result = evaluateMainMergeQueueWriterGuard({
      eventName: 'push',
      ref: 'refs/heads/main',
      pushActor: 'jovie-bot[bot]',
      queueProven: false,
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'main-commit-without-merge-queue');
  });
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  createGithubPrMergeQueueBackend,
  DIRECT_MAIN_WRITER_SWITCH_CRITERIA,
  intakeChangeId,
  parseIntakeRequest,
  submitToMergeQueue,
} from '../merge-queue-intake.mjs';

describe('merge-queue intake (JOV-18432)', () => {
  it('parses branch and metadata', () => {
    const request = parseIntakeRequest({
      branch: 'cursor/foo-a2c3',
      metadata: {
        linearIssueId: 'JOV-1',
        builderModel: 'grok-4.7',
        risk: 'low',
      },
    });
    assert.equal(request.metadata.risk, 'low');
    assert.equal(intakeChangeId(request), 'JovieInc/Jovie@cursor/foo-a2c3');
  });

  it('routes through the github PR backend without agents touching gh', async () => {
    const backend = createGithubPrMergeQueueBackend(async () => ({
      prUrl: `https://github.com/JovieInc/Jovie/pull/99`,
      prNumber: 99,
    }));
    const receipt = await submitToMergeQueue(
      {
        branch: 'cursor/bar-a2c3',
        metadata: { linearIssueId: 'JOV-2' },
      },
      backend
    );
    assert.equal(receipt.backend, 'github-pr-merge-queue');
    assert.equal(receipt.prNumber, 99);
  });

  it('disables auto-merge after publication so the review hold can keep the PR out', () => {
    const source = readFileSync(
      new URL('../../merge-queue-intake.mjs', import.meta.url),
      'utf8'
    );
    assert.match(source, /--disable-auto/);
    assert.match(source, /runGh\(/);
    assert.doesNotMatch(source, /spawnSync\('gh'/);
  });

  it('documents direct-main switch criteria', () => {
    assert.equal(
      DIRECT_MAIN_WRITER_SWITCH_CRITERIA.crossFamilyReviewGateIssue,
      'JOV-18433'
    );
    assert.equal(
      DIRECT_MAIN_WRITER_SWITCH_CRITERIA.mergeGroupFailureRateBelowThresholdDays,
      7
    );
  });
});

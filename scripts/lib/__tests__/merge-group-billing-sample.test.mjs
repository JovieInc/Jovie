import { describe, expect, it } from 'vitest';
import {
  billedMinutesForJob,
  summarizeMergeGroupRunJobs,
} from '../merge-group-billing-sample.mjs';

describe('merge-group billing sample (JOV-17039)', () => {
  it('rounds each job up to the next whole minute', () => {
    expect(billedMinutesForJob(2)).toBe(1);
    expect(billedMinutesForJob(30)).toBe(1);
    expect(billedMinutesForJob(61)).toBe(2);
  });

  it('counts short jobs under 30 seconds', () => {
    const summary = summarizeMergeGroupRunJobs([
      {
        id: 1,
        name: 'ci-fast',
        conclusion: 'success',
        started_at: '2026-12-08T10:00:00Z',
        completed_at: '2026-12-08T10:00:02Z',
      },
      {
        id: 2,
        name: 'Unit Tests 1/14',
        conclusion: 'success',
        started_at: '2026-12-08T10:00:00Z',
        completed_at: '2026-12-08T10:05:00Z',
      },
    ]);
    expect(summary.shortJobs).toBe(1);
    expect(summary.billedMinutes).toBe(6);
    expect(summary.runJobs).toBe(2);
  });
});

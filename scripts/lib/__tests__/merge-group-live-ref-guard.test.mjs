import { describe, expect, it } from 'vitest';
import { evaluateMergeGroupLiveRef } from '../merge-group-live-ref-guard.mjs';

const REPO = 'JovieInc/Jovie';
const PR = 20546;
const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);
const HEAD_REF = `refs/heads/gh-readonly-queue/main/pr-${PR}-${SHA_A}`;

describe('merge-group live ref guard', () => {
  it('treats an exact queue ref match as live', () => {
    const verdict = evaluateMergeGroupLiveRef({
      repository: REPO,
      headRef: HEAD_REF,
      headSha: SHA_A,
      lsRemote: () => ({
        status: 0,
        stdout: `${SHA_A}\t${HEAD_REF}\n`,
        stderr: '',
      }),
    });
    expect(verdict).toEqual({
      live: true,
      prNumber: PR,
      reason: 'queue_ref_current',
      shortRef: HEAD_REF.replace(/^refs\/heads\//, ''),
    });
  });

  it('neutralizes when git reports the ref deleted (superseded group)', () => {
    const verdict = evaluateMergeGroupLiveRef({
      repository: REPO,
      headRef: HEAD_REF,
      headSha: SHA_A,
      lsRemote: () => ({ status: 2, stdout: '', stderr: '' }),
    });
    expect(verdict.live).toBe(false);
    expect(verdict.reason).toBe('queue_ref_deleted');
    expect(verdict.prNumber).toBe(PR);
  });

  it('neutralizes when the ref moved to another SHA (newer group)', () => {
    const verdict = evaluateMergeGroupLiveRef({
      repository: REPO,
      headRef: HEAD_REF,
      headSha: SHA_A,
      lsRemote: () => ({
        status: 0,
        stdout: `${SHA_B}\t${HEAD_REF}\n`,
        stderr: '',
      }),
    });
    expect(verdict.live).toBe(false);
    expect(verdict.reason).toBe('queue_ref_moved');
  });
});

import { describe, expect, it, vi } from 'vitest';
import {
  conflictRemediationResolved,
  doctorOwnedIssue,
  normalizePullRequest,
} from '../linear-conflict-holds.mjs';
import { syncLinearIssueOnMerge } from '../linear-sync-on-merge.mjs';
import {
  createWorld,
  HARNESS_MANIFEST,
  NO_UI_MATRIX,
  REPO,
} from './fixtures/validation-world.mjs';

describe('normalizePullRequest (relocated, JOV-14764)', () => {
  it('normalizes pull records defensively', () => {
    expect(
      normalizePullRequest({
        number: 7,
        title: 't',
        body: 'b',
        state: 'OPEN',
        isDraft: true,
        head: { ref: 'x' },
        html_url: 'u',
      })
    ).toEqual({
      number: 7,
      title: 't',
      body: 'b',
      state: 'open',
      draft: true,
      headRef: 'x',
      url: 'u',
    });
    expect(normalizePullRequest(null)).toEqual({
      number: 0,
      title: '',
      body: '',
      state: '',
      draft: false,
      headRef: '',
      url: '',
    });
    expect(
      normalizePullRequest({ number: 'x', headRefName: 'h', url: 'u2' }).number
    ).toBe(0);
  });
});

describe('conflictRemediationResolved (relocated, JOV-14764)', () => {
  const issue = { labels: ['remediation:pr-22-conflict'] };
  it('stays unresolved while a complete scan still lists the pull request', () => {
    expect(
      conflictRemediationResolved(issue, {
        pulls: [{ number: 22 }],
        complete: true,
      })
    ).toBe(false);
  });
  it('resolves when a complete scan no longer lists the pull request', () => {
    expect(
      conflictRemediationResolved(issue, { pulls: [], complete: true })
    ).toBe(true);
  });
  it('proves nothing on an incomplete scan or without the label', () => {
    expect(
      conflictRemediationResolved(issue, { pulls: [], complete: false })
    ).toBeNull();
    expect(
      conflictRemediationResolved({ labels: [] }, { pulls: [], complete: true })
    ).toBeNull();
  });
});

describe('doctorOwnedIssue (JOV-14764)', () => {
  it('recognizes doctor-key and doctor-fix body markers', () => {
    expect(
      doctorOwnedIssue({ description: 'alert\n<!-- doctor-key:abc123 -->\n' })
    ).toBe(true);
    expect(
      doctorOwnedIssue({ description: `<!-- doctor-fix:${'a'.repeat(40)} -->` })
    ).toBe(true);
  });
  it('is false for ordinary issues and missing bodies', () => {
    expect(doctorOwnedIssue({ description: 'plain body' })).toBe(false);
    expect(doctorOwnedIssue({})).toBe(false);
    expect(doctorOwnedIssue(null)).toBe(false);
  });
});

describe('reconcileIssueLifecycle doctor exclusion (JOV-14764)', () => {
  const env = {
    LINEAR_API_KEY: 'lin_test',
    GITHUB_TOKEN: 'gh_test',
    GITHUB_REPOSITORY: REPO,
    PR_NUMBER: '101',
    PR_BODY: '<!-- linear-issue-identifier:JOV-1 -->',
  };
  it('skips doctor-owned issues: only the lanes doctor moves them', async () => {
    const { world, fetchImpl } = createWorld();
    world.issues['JOV-1'].description = 'alert\n<!-- doctor-key:deadbeef -->';
    const logs = [];
    const result = await syncLinearIssueOnMerge({
      env,
      fetchImpl,
      harnessManifest: HARNESS_MANIFEST,
      assuranceMatrix: NO_UI_MATRIX,
      verifyMarker: () => true,
      log: message => {
        logs.push(message);
      },
    });
    expect(result.action).toBe('skip');
    expect(result.identifier).toBe('JOV-1');
    expect(logs.some(message => message.includes('doctor-owned'))).toBe(true);
    expect(world.updates).toEqual([]);
    expect(world.comments).toEqual([]);
  });
  it('still enters the lifecycle for ordinary issues', async () => {
    const { world, fetchImpl } = createWorld();
    const result = await syncLinearIssueOnMerge({
      env,
      fetchImpl,
      harnessManifest: HARNESS_MANIFEST,
      assuranceMatrix: NO_UI_MATRIX,
      verifyMarker: () => true,
      log: () => {},
    });
    expect(result.action).toBe('moved');
    expect(world.updates).toEqual(['JOV-1:Done']);
  });
});

describe('lifecycle helper load failures', () => {
  async function withImportFailure(error, check) {
    vi.resetModules();
    // Reject namespace resolution with the native error shape. A throwing
    // mock factory wraps the error and loses ERR_MODULE_NOT_FOUND's URL.
    vi.doMock('../linear-conflict-holds.mjs', () =>
      Object.defineProperty({}, 'then', {
        get() {
          throw error;
        },
      })
    );
    try {
      await check(() => import('../linear-sync-on-merge.mjs'));
    } finally {
      vi.doUnmock('../linear-conflict-holds.mjs');
      vi.resetModules();
    }
  }

  it('keeps quota classification available but refuses every lifecycle entry before I/O when the helper is absent', async () => {
    const error = Object.assign(new Error('missing lifecycle helper'), {
      code: 'ERR_MODULE_NOT_FOUND',
      url: new URL('../linear-conflict-holds.mjs', import.meta.url).href,
    });
    await withImportFailure(error, async load => {
      const entry = await load();
      const fetchImpl = vi.fn(() => {
        throw new Error('lifecycle must refuse before reading or writing');
      });
      expect(entry.installationQuotaClassifierReady).toBe(true);
      for (const mode of ['merge', 'sweep']) {
        await expect(
          entry.syncLinearIssueOnMerge({
            env: {
              LINEAR_API_KEY: 'lin_test',
              GITHUB_TOKEN: 'gh_test',
              GITHUB_REPOSITORY: REPO,
              PR_NUMBER: '101',
              PR_BODY: '<!-- linear-issue-identifier:JOV-1 -->',
              LIFECYCLE_MODE: mode,
            },
            fetchImpl,
            log: () => {},
          })
        ).rejects.toThrow('lifecycle writes are forbidden');
      }
      expect(() => entry.normalizePullRequest({ number: 101 })).toThrow(
        'lifecycle writes are forbidden'
      );
      expect(() =>
        entry.conflictRemediationResolved({ labels: [] }, { pulls: [] })
      ).toThrow('lifecycle writes are forbidden');
      expect(fetchImpl).not.toHaveBeenCalled();
    });
  });

  it.each([
    Object.assign(new Error('missing transitive dependency'), {
      code: 'ERR_MODULE_NOT_FOUND',
      url: new URL('../another-helper.mjs', import.meta.url).href,
    }),
    new SyntaxError('invalid lifecycle helper'),
  ])(
    'propagates other module failures without admitting writes: %s',
    async error => {
      await withImportFailure(error, async load => {
        await expect(load()).rejects.toBe(error);
      });
    }
  );
});

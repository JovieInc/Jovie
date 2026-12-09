import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import {
  collectCustomerCandidates,
  fetchCustomerEvidence,
} from '../daily-changelog-collector.mjs';
import { assertPublicationBinding } from '../daily-changelog-publication.mjs';

const sha = 'a'.repeat(40);
const marker = {
  sha,
  deploymentId: 'dpl_1',
  controllerRun: '123',
  controllerAttempt: '1',
  authSmoke: 'not-required',
  terminalReason: 'promoted',
  releasePolicy: {
    schema: 'jovie.release-risk-receipt/v1',
    originalClassification: { requires_smoke: false },
    ovie: {
      rangeRisk: { candidateSha: sha, unknown: false, requiresSmoke: false },
    },
  },
};
const buildInfo = {
  environment: 'production',
  commitSha: sha,
  deploymentId: 'dpl_1',
};
const controller = { verified: true, runId: 123, attempt: 1 };

describe('verified customer publication recovery', () => {
  it('runs after verified releases even if an optional ancestor was skipped', () => {
    const workflow = /** @type {{jobs: Record<string, {if: string}>}} */ (
      load(readFileSync('.github/workflows/production-controller.yml', 'utf8'))
    );
    const job = workflow.jobs['publish-customer-changelog'];
    expect(job.if).toContain('!cancelled()');
    expect(job.if).toContain("needs.production-verified.result == 'success'");
    expect(job.if).toContain("needs.authorize-production.result == 'success'");
    expect(job.if).toContain(
      "needs.production-verified.outputs.verified == 'true'"
    );
    expect(job.if).toContain(
      "needs.authorize-production.outputs.run_web == 'true'"
    );
  });

  it('accepts an exact verified no-smoke-required receipt but rejects missing or contradictory policy', () => {
    expect(() =>
      assertPublicationBinding(marker, buildInfo, controller)
    ).not.toThrow();
    for (const patch of [
      { releasePolicy: undefined },
      {
        releasePolicy: {
          ...marker.releasePolicy,
          originalClassification: { requires_smoke: true },
        },
      },
      {
        releasePolicy: {
          ...marker.releasePolicy,
          ovie: {
            rangeRisk: {
              ...marker.releasePolicy.ovie.rangeRisk,
              unknown: true,
            },
          },
        },
      },
      {
        releasePolicy: {
          ...marker.releasePolicy,
          ovie: {
            rangeRisk: {
              ...marker.releasePolicy.ovie.rangeRisk,
              requiresSmoke: true,
            },
          },
        },
      },
      {
        releasePolicy: {
          ...marker.releasePolicy,
          ovie: {
            rangeRisk: {
              ...marker.releasePolicy.ovie.rangeRisk,
              candidateSha: 'b'.repeat(40),
            },
          },
        },
      },
      { authSmoke: 'failed' },
    ])
      expect(() =>
        assertPublicationBinding({ ...marker, ...patch }, buildInfo, controller)
      ).toThrow();
  });

  it('follows a bounded first-party redirect and preserves the final content', async () => {
    const calls = [];
    const response = await fetchCustomerEvidence(
      'https://jov.ie/tim/take-me-over',
      async url => {
        calls.push(url);
        if (calls.length === 1)
          return {
            status: 308,
            headers: new Headers({ location: '/tim/current' }),
          };
        return { status: 200, ok: true, text: async () => 'Take Me Over' };
      }
    );
    expect(calls).toEqual([
      'https://jov.ie/tim/take-me-over',
      'https://jov.ie/tim/current',
    ]);
    expect(await response.text()).toBe('Take Me Over');
  });

  it('collects a deployed outcome through its approved redirected customer path', async () => {
    const note = {
      issueId: 'JOV-12716',
      outcomeKey: 'legacy-release-links-resolve',
      audience: 'public',
      visibility: 'public',
      releaseWorthy: true,
      section: 'Fixed',
      text: 'Shared release links keep working: Fans can open a release after its address changes.',
      availability: { status: 'ga', prerequisites: [] },
      evidence: [
        { url: 'https://jov.ie/tim/take-me-over', contains: 'Take Me Over' },
      ],
    };
    const candidates = await collectCustomerCandidates({
      markdown: '',
      marker,
      observedAt: '2026-11-19T08:00:00Z',
      git: async (_args, options) => (options?.status ? 0 : 'fix (#25728)'),
      graphql: async () => ({
        data: {
          repository: {
            p25728: {
              number: 25728,
              state: 'MERGED',
              baseRefName: 'main',
              mergeCommit: { oid: sha },
              body: `<!-- customer-changelog/v1 ${JSON.stringify(note)} -->`,
            },
          },
        },
      }),
      fetchPage: async url =>
        url.endsWith('/take-me-over')
          ? { status: 308, headers: new Headers({ location: '/tim/current' }) }
          : { status: 200, ok: true, text: async () => 'Take Me Over' },
    });
    expect(candidates[0]).toMatchObject({
      ancestor: true,
      evidencePassed: true,
      evidenceReceipts: [
        { url: 'https://jov.ie/tim/take-me-over', status: 200, passed: true },
      ],
    });
  });

  it.each([
    'https://evil.example/path',
    'http://jov.ie/path',
    'https://docs.jov.ie/path',
    'https://user@jov.ie/path',
  ])('rejects redirect to %s before requesting it', async location => {
    const calls = [];
    await expect(
      fetchCustomerEvidence('https://jov.ie/start', async url => {
        calls.push(url);
        return { status: 302, headers: new Headers({ location }) };
      })
    ).rejects.toThrow();
    expect(calls).toHaveLength(1);
  });

  it('rejects redirect loops within a bounded number of requests', async () => {
    let calls = 0;
    await expect(
      fetchCustomerEvidence('https://jov.ie/start', async () => {
        calls += 1;
        return { status: 308, headers: new Headers({ location: '/start' }) };
      })
    ).rejects.toThrow();
    expect(calls).toBeLessThanOrEqual(6);
  });
});

describe('rolling customer changelog publication', () => {
  const HEAD = 'a'.repeat(40);
  const PR_NUMBER = 4164;

  const workflow =
    /** @type {{jobs: Record<string, {steps: Array<{id?: string, run?: string}>}>}} */ (
      load(readFileSync('.github/workflows/production-controller.yml', 'utf8'))
    );
  const publish = workflow.jobs['publish-customer-changelog'].steps.find(
    step => step.id === 'publish'
  ).run;

  it('protects queued heads and pins the previous branch head when refreshing', () => {
    expect(publish).not.toContain('pr close');
    expect(publish).toContain('release/daily-changelog-rolling');
    expect(publish).toContain('.isInMergeQueue == false');
    expect(publish).toContain(
      '--force-with-lease="refs/heads/$branch:$previous_head"'
    );
  });

  it.each([
    { helperExit: 0, originExit: 0, existingPr: false },
    { helperExit: 0, originExit: 0, existingPr: true },
    { helperExit: 1, originExit: 0, existingPr: false },
    { helperExit: 0, originExit: 1, existingPr: false },
  ])(
    'the publisher emits origin before proof and propagates $helperExit/$originExit failures',
    ({ helperExit, originExit, existingPr }) => {
      const start = publish.indexOf('if [ -z "$pr" ]; then');
      const script = publish.slice(start);
      const fixtureHome = mkdtempSync(
        join(tmpdir(), 'changelog-shell-startup-')
      );
      writeFileSync(
        join(fixtureHome, '.bashrc'),
        "printf '%s\\n' fixture-startup-noise >&2\n"
      );
      let result;
      try {
        result = spawnSync(
          'bash',
          [
            '--noprofile',
            '--norc',
            '-euc',
            `
      pr=${existingPr ? PR_NUMBER : ''}
      branch=release/daily-changelog-test
      RUNNER_TEMP="$HOME"
      mkdir -p "$RUNNER_TEMP/customer-changelog"
      gh() {
        if [ "$1 $2" = 'pr create' ]; then echo created-draft >&2;
        elif [ "$1 $2" = 'pr view' ]; then echo ${PR_NUMBER};
        else return 1; fi
      }
      git() { [ "$1 $2" = 'rev-parse HEAD' ] && echo ${HEAD}; }
      python3() { echo emitted-origin >&2; return ${originExit}; }
      node() {
        if [ "$1" = packages/api-client/cli.ts ]; then echo ${PR_NUMBER};
        else echo attached-proof >&2; printf '%s\\n' "$@"; return ${helperExit}; fi
      }
      ${script}
    `,
          ],
          {
            encoding: 'utf8',
            env: {
              ...process.env,
              HOME: fixtureHome,
              SHLVL: '0',
              SSH_CLIENT: 'fixture',
              BASH_ENV: undefined,
              ENV: undefined,
            },
          }
        );
      } finally {
        rmSync(fixtureHome, { recursive: true, force: true });
      }
      expect(result.status, result.stderr).toBe(originExit || helperExit);
      expect(result.stderr.trim().split('\n')).toEqual([
        ...(existingPr ? [] : ['created-draft']),
        'emitted-origin',
        ...(originExit ? [] : ['attached-proof']),
      ]);
      expect(
        result.stdout.trim() ? result.stdout.trim().split('\n') : []
      ).toEqual(
        originExit
          ? []
          : [
              'scripts/attach-changelog-writer-proof.mjs',
              '--pr',
              String(PR_NUMBER),
              '--head',
              HEAD,
            ]
      );
    }
  );
});

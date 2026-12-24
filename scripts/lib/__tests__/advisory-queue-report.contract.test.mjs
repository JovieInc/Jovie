import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it, vi } from 'vitest';
import { readQueueRunJobs } from '../../../.github/scripts/advisory-queue-report.mjs';
import {
  advisoryReportDecision,
  advisoryReportFromJobs,
} from '../../../.github/scripts/merge-group-proof.mjs';
import { clearRemediationLabelCache } from '../linear-issue-intake.mjs';

const FINGERPRINT = 'merge-queue-advisory-storybook';
const LANE = 'Storybook Surface Matrix (combined) (1)';
const STATES = [
  { id: 'st-backlog', name: 'Backlog', type: 'backlog' },
  { id: 'st-done', name: 'Done', type: 'completed' },
];

const lane = (status, conclusion) => ({ name: LANE, status, conclusion });

function linear() {
  const team = {
    issue: null,
    queries: [],
    creates: 0,
    fetchImpl: async (_url, init) => {
      const { query, variables } = JSON.parse(String(init.body));
      team.queries.push(query.match(/(?:query|mutation)\s+(\w+)/)?.[1]);
      const stateOf = id => STATES.find(state => state.id === id);
      if (query.includes('issueCreate')) {
        team.creates += 1;
        team.issue = {
          id: 'issue-1',
          identifier: 'JOV-1',
          url: 'https://linear.app/jovie/issue/JOV-1',
          title: variables.title,
          description: variables.description,
          state: stateOf(variables.stateId) ?? STATES[0],
          labels: {
            nodes: [{ id: 'lbl', name: `remediation:${FINGERPRINT}` }],
          },
        };
        return Response.json({
          data: { issueCreate: { success: true, issue: team.issue } },
        });
      }
      if (query.includes('commentCreate')) {
        return Response.json({
          data: { commentCreate: { success: true, comment: { id: 'c1' } } },
        });
      }
      if (query.includes('issueUpdate')) {
        const input = variables.input ?? { stateId: variables.stateId };
        if (input.stateId) team.issue.state = stateOf(input.stateId);
        return Response.json({
          data: { issueUpdate: { success: true, issue: team.issue } },
        });
      }
      return Response.json({
        data: {
          team: {
            states: { nodes: STATES },
            labels: {
              nodes: [{ id: 'lbl', name: `remediation:${FINGERPRINT}` }],
            },
          },
          issues: { nodes: team.issue ? [team.issue] : [] },
        },
      });
    },
  };
  return team;
}

let entry = 0;
async function report(team, { number, conclusion, saved = undefined }) {
  clearRemediationLabelCache();
  const stateFile = join(mkdtempSync(join(tmpdir(), 'advisory-')), 'state');
  if (saved !== undefined) writeFileSync(stateFile, saved);
  const values = {
    LINEAR_API_KEY: 'fixture',
    REMEDIATION_INTAKE_DISABLED: '',
    REMEDIATION_MODE: 'monitor',
    REMEDIATION_WORKFLOW_PROOF: '1',
    REMEDIATION_WORKFLOW_RESULTS: '',
    REMEDIATION_CONCLUSION: conclusion,
    REMEDIATION_FINGERPRINT: FINGERPRINT,
    REMEDIATION_SOURCE: 'merge-queue-advisory-report.yml',
    REMEDIATION_DETAIL: conclusion === 'failure' ? `Failed jobs: ${LANE}` : '',
    REMEDIATION_RUN_URL: `https://github.com/JovieInc/Jovie/actions/runs/${1000 + number}`,
    REMEDIATION_GATE_STEADY_GREEN: '1',
    REMEDIATION_PREVIOUS_FILE: stateFile,
    REMEDIATION_STATE_FILE: stateFile,
    REMEDIATION_FAIL_OPEN: '1',
    GITHUB_EVENT_NAME: 'workflow_run',
    GITHUB_JOB: 'report',
    GITHUB_RUN_ID: String(1000 + number),
    GITHUB_RUN_NUMBER: String(number),
    GITHUB_RUN_ATTEMPT: '1',
    GITHUB_SHA: String(number).padStart(40, 'a'),
  };
  for (const [key, value] of Object.entries(values)) vi.stubEnv(key, value);
  vi.stubGlobal('fetch', team.fetchImpl);
  const lines = [];
  const log = vi
    .spyOn(console, 'log')
    .mockImplementation(line => lines.push(String(line)));
  try {
    entry += 1;
    await import(
      new URL(
        `../../remediation-signal-intake.mjs?advisory-${entry}`,
        import.meta.url
      ).href
    );
  } finally {
    log.mockRestore();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
  return {
    outcome: JSON.parse(lines.find(line => line.startsWith('{'))),
    state: readFileSync(stateFile, 'utf8'),
  };
}

describe('merge-queue advisory report', () => {
  it('still running, no issue filed and none closed', async () => {
    const team = linear();
    team.issue = {
      id: 'issue-open',
      identifier: 'JOV-9',
      state: { id: 'st-backlog', name: 'Backlog', type: 'backlog' },
    };
    const jobs = [lane('in_progress', null)];
    expect(advisoryReportDecision(jobs)).toBe('skip');
    expect(advisoryReportFromJobs(jobs, { complete: false })).toBe('skip');
    expect(team.queries).toEqual([]);
    expect(team.creates).toBe(0);
    expect(team.issue.state.type).toBe('backlog');
    expect(team.issue.identifier).toBe('JOV-9');
  });

  it('fails after main looked, exactly one issue', async () => {
    const team = linear();
    expect(advisoryReportDecision([lane('in_progress', null)])).toBe('skip');
    expect(team.issue).toBeNull();

    const failed = [lane('completed', 'failure')];
    expect(advisoryReportDecision(failed)).toBe('failure');
    const first = await report(team, { number: 1, conclusion: 'failure' });
    const second = await report(team, {
      number: 2,
      conclusion: 'failure',
      saved: first.state,
    });
    expect(team.creates).toBe(1);
    expect(team.issue.identifier).toBe('JOV-1');
    expect(team.issue.state.type).toBe('backlog');
    expect(second.outcome.action).not.toBe('green');
  });

  it('passes after main looked, the open issue is resolved', async () => {
    const team = linear();
    await report(team, { number: 1, conclusion: 'failure' });
    expect(team.issue.state.type).toBe('backlog');
    expect(advisoryReportDecision([lane('in_progress', null)])).toBe('skip');
    expect(team.issue.state.type).toBe('backlog');

    const passed = [lane('completed', 'success')];
    expect(advisoryReportDecision(passed)).toBe('success');
    const resolved = await report(team, { number: 2, conclusion: 'success' });
    expect(resolved.outcome).toMatchObject({ ok: true, action: 'green' });
    expect(team.issue.state.type).toBe('completed');
    expect(team.creates).toBe(1);
  });

  it('does not report from an incomplete list', () => {
    const ready = {
      name: 'PR Ready',
      status: 'completed',
      conclusion: 'success',
    };
    expect(
      advisoryReportFromJobs([lane('completed', 'success')], {
        complete: false,
      })
    ).toBe('skip');
    expect(
      advisoryReportFromJobs([ready, lane('completed', 'failure')], {
        complete: false,
      })
    ).toBe('skip');
    expect(advisoryReportDecision([lane('completed', 'skipped')])).toBe('skip');
  });

  it('skips an ejected group with a failed Storybook lane', () => {
    expect(advisoryReportFromJobs([lane('completed', 'failure')])).toBe('skip');
  });

  it('skips an ejected group with a passing Storybook lane', () => {
    expect(advisoryReportFromJobs([lane('completed', 'success')])).toBe('skip');
  });

  it('files when the merged group has a failed Storybook lane', () => {
    expect(
      advisoryReportFromJobs([
        { name: 'PR Ready', status: 'completed', conclusion: 'success' },
        lane('completed', 'failure'),
      ])
    ).toBe('failure');
  });

  it('skips a Storybook lane that was only cancelled', () => {
    expect(
      advisoryReportFromJobs([
        { name: 'PR Ready', status: 'completed', conclusion: 'success' },
        lane('completed', 'cancelled'),
      ])
    ).toBe('skip');
  });

  it('still files when a cancelled shard sits beside a real failure', () => {
    expect(
      advisoryReportFromJobs([
        { name: 'PR Ready', status: 'completed', conclusion: 'success' },
        lane('completed', 'cancelled'),
        {
          name: 'Storybook Surface Matrix (combined) (2)',
          status: 'completed',
          conclusion: 'failure',
        },
      ])
    ).toBe('failure');
  });
});

describe('advisory report wiring', () => {
  const ci =
    /** @type {{ jobs: Record<string, { needs?: string[], steps: Array<{ name?: string, if?: string, uses?: string, with?: { conclusion?: string, fingerprint?: string, detail?: string } }> }> }} */ (
      load(readFileSync('.github/workflows/ci.yml', 'utf8'))
    );
  const reporter =
    /** @type {{ on: { workflow_run: { workflows: string[], types: string[] } }, jobs: { report: { if?: string, steps: Array<{ if?: string, uses?: string, with?: { fingerprint?: string, detail?: string } }> } } }} */ (
      load(
        readFileSync(
          '.github/workflows/merge-queue-advisory-report.yml',
          'utf8'
        )
      )
    );
  const ready = ci.jobs['ci-merge-group-ready'];
  const provenance = ci.jobs['main-queue-provenance'];
  const mainReport = provenance.steps.find(step =>
    step.name?.includes('Report the Storybook')
  );
  const laterReport = reporter.jobs.report.steps.find(
    step => step.uses === './.github/actions/report-outcome'
  );

  it('keeps a running lane off the main report and off PR Ready', () => {
    expect(mainReport.if).toContain("advisory_report != 'skip'");
    expect(mainReport.with.conclusion).toBe(
      '${{ steps.verified.outputs.advisory_report }}'
    );
    expect(mainReport.with.conclusion).not.toContain('||');
    expect(mainReport.with.fingerprint).toBe(FINGERPRINT);
    expect(ready.needs).not.toContain('ci-storybook-surfaces');
    expect(Object.keys(ci.jobs)).not.toContain('ci-storybook-advisory-report');
  });

  it('reports a finished lane once from the post-completion workflow', () => {
    expect(reporter.on.workflow_run.workflows).toEqual(['CI']);
    expect(reporter.on.workflow_run.types).toEqual(['completed']);
    expect(laterReport.if).toBe("steps.decide.outputs.conclusion != 'skip'");
    expect(laterReport.with.fingerprint).toBe(FINGERPRINT);
    expect(String(laterReport.with.detail)).not.toContain('shipped');
    expect(String(mainReport.with.detail)).not.toContain('shipped');
    expect(reporter.jobs.report.if).toContain("event == 'merge_group'");
  });

  it('lets only the advisory fingerprint report a queue-ref workflow_run', () => {
    const action =
      /** @type {{ runs: { steps: Array<{ id?: string, run?: string }> } }} */ (
        load(readFileSync('.github/actions/report-outcome/action.yml', 'utf8'))
      );
    const script = action.runs.steps.find(step => step.id === 'decide').run;
    const decide = env => {
      const output = join(mkdtempSync(join(tmpdir(), 'decide-')), 'out');
      const result = spawnSync('bash', ['-euo', 'pipefail', '-c', script], {
        env: {
          ...process.env,
          RESULTS: '',
          CONCLUSION: 'failure',
          DETAIL: '',
          WORKFLOW_REF:
            'JovieInc/Jovie/.github/workflows/merge-queue-advisory-report.yml@main',
          GITHUB_OUTPUT: output,
          ...env,
        },
        encoding: 'utf8',
      });
      expect(result.status, result.stderr).toBe(0);
      return Object.fromEntries(
        readFileSync(output, 'utf8')
          .trim()
          .split('\n')
          .map(line => line.split('='))
      );
    };
    expect(
      decide({
        EVENT_NAME: 'workflow_run',
        UPSTREAM_BRANCH: 'gh-readonly-queue/main/pr-1-abc',
        FINGERPRINT,
      }).conclusion
    ).toBe('failure');
    expect(
      decide({
        EVENT_NAME: 'workflow_run',
        UPSTREAM_BRANCH: 'gh-readonly-queue/main/pr-1-abc',
        FINGERPRINT: '',
      }).conclusion
    ).toBe('skip');
    expect(
      decide({
        EVENT_NAME: 'workflow_run',
        UPSTREAM_BRANCH: 'feature/other',
        FINGERPRINT,
      }).conclusion
    ).toBe('skip');
    expect(
      decide({
        EVENT_NAME: 'merge_group',
        UPSTREAM_BRANCH: '',
        FINGERPRINT,
      }).conclusion
    ).toBe('skip');
  });
});

describe('queue run jobs list', () => {
  it('treats an unreadable list as incomplete', async () => {
    await expect(
      readQueueRunJobs({
        repository: 'JovieInc/Jovie',
        runId: '12',
        runAttempt: '1',
        token: 'token',
        fetchImpl: /** @type {typeof fetch} */ (
          /** @type {unknown} */ (
            async () => ({ ok: false, json: async () => ({}) })
          )
        ),
      })
    ).resolves.toEqual({ jobs: [], complete: false });
  });
});

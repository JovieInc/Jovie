import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { clearRemediationLabelCache } from '../linear-issue-intake.mjs';

const FINGERPRINT = 'workflow-staging-checkout-certification';
const SOURCE = 'staging-checkout-certification.yml';
const LABEL = `remediation:${FINGERPRINT}`;
const STATES = [
  { id: 'st-backlog', name: 'Backlog', type: 'backlog' },
  { id: 'st-done', name: 'Done', type: 'completed' },
];

/** One Linear team that keeps its repair issue between runs. */
function linear() {
  const team = {
    issue: null,
    queries: [],
    comments: [],
    down: false,
    reset() {
      team.queries = [];
    },
  };
  const reply = data => new Response(JSON.stringify({ data }));
  const nodes = () => (team.issue ? [team.issue] : []);
  team.fetchImpl = async (_url, init) => {
    const { query, variables } = JSON.parse(String(init.body));
    team.queries.push(query.match(/(?:query|mutation)\s+(\w+)/)?.[1]);
    if (team.down) return new Response('{}', { status: 400 });
    const stateOf = id => STATES.find(state => state.id === id);
    if (query.includes('issueCreate')) {
      team.issue = {
        id: 'issue-1',
        identifier: 'JOV-1',
        url: 'https://linear.app/jovie/issue/JOV-1',
        title: variables.title,
        description: variables.description,
        state: stateOf(variables.stateId) ?? STATES[0],
        labels: { nodes: [{ id: 'lbl', name: LABEL }] },
      };
      return reply({ issueCreate: { success: true, issue: team.issue } });
    }
    if (query.includes('commentCreate')) {
      team.comments.push(variables.body);
      return reply({
        commentCreate: { success: true, comment: { id: 'comment-1' } },
      });
    }
    if (query.includes('issueUpdate')) {
      const input = variables.input ?? { stateId: variables.stateId };
      if (input.description) team.issue.description = input.description;
      if (input.stateId) team.issue.state = stateOf(input.stateId);
      return reply({ issueUpdate: { success: true, issue: team.issue } });
    }
    return reply({
      team: {
        states: { nodes: STATES },
        labels: { nodes: [{ id: 'lbl', name: LABEL }] },
      },
      issues: { nodes: nodes() },
    });
  };
  return team;
}

let entry = 0;
/**
 * Run the real intake the way report-outcome does.
 * @param {ReturnType<typeof linear>} team
 * @param {{ number: number, jobs: Record<string, string>, event?: string, saved?: string }} run
 */
async function report(team, { number, jobs, event = 'workflow_run', saved }) {
  clearRemediationLabelCache();
  team.reset();
  const stateFile = join(mkdtempSync(join(tmpdir(), 'outcome-')), 'state');
  if (saved !== undefined) writeFileSync(stateFile, saved);
  const failed = Object.keys(jobs).filter(id => jobs[id] === 'failure');
  const values = {
    LINEAR_API_KEY: 'fixture',
    REMEDIATION_INTAKE_DISABLED: '',
    REMEDIATION_MODE: 'monitor',
    REMEDIATION_WORKFLOW_PROOF: '1',
    REMEDIATION_WORKFLOW_RESULTS: JSON.stringify(
      Object.fromEntries(
        Object.entries(jobs).map(([id, result]) => [id, { result }])
      )
    ),
    REMEDIATION_CONCLUSION: failed.length ? 'failure' : 'success',
    REMEDIATION_FINGERPRINT: FINGERPRINT,
    REMEDIATION_SOURCE: SOURCE,
    REMEDIATION_DETAIL: failed.length
      ? `Failed jobs: ${failed.join(', ')}`
      : '',
    REMEDIATION_RUN_URL: `https://github.com/JovieInc/Jovie/actions/runs/${1000 + number}`,
    REMEDIATION_GATE_STEADY_GREEN: '1',
    REMEDIATION_PREVIOUS_FILE: stateFile,
    REMEDIATION_STATE_FILE: stateFile,
    REMEDIATION_FAIL_OPEN: '1',
    GITHUB_EVENT_NAME: event,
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
        `../../remediation-signal-intake.mjs?recovery-${entry}`,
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
    state: existsSync(stateFile) ? readFileSync(stateFile, 'utf8') : '',
  };
}

describe('repair issue recovery without a saved outcome', () => {
  it('closes the repair issue an earlier workflow_run failure opened', async () => {
    const team = linear();
    await report(team, { number: 1, jobs: { certify: 'failure' } });
    expect(team.issue.state.type).toBe('backlog');

    const pass = await report(team, {
      number: 2,
      jobs: { certify: 'success' },
    });
    expect(pass.outcome).toMatchObject({ ok: true, action: 'green' });
    expect(team.issue.state.type).toBe('completed');
    expect(team.comments.at(-1)).toContain('certify: run 1002, attempt 1');
  });

  it('spends one read on a pass with no open repair issue', async () => {
    const team = linear();
    const pass = await report(team, {
      number: 1,
      jobs: { certify: 'success' },
    });
    expect(pass.outcome).toMatchObject({
      action: 'skip',
      reason: 'steady_green',
    });
    expect(team.queries).toEqual(['FindRemediationForGreen']);
  });

  it('spends no read on a pass whose saved outcome was green', async () => {
    const team = linear();
    const first = await report(team, {
      number: 1,
      event: 'push',
      jobs: { certify: 'success' },
    });
    const second = await report(team, {
      number: 2,
      event: 'push',
      jobs: { certify: 'success' },
      saved: first.state,
    });
    expect(second.outcome.reason).toBe('steady_green');
    expect(team.queries).toEqual([]);
  });

  it('keeps every failed job across failures until each one passes', async () => {
    const team = linear();
    await report(team, {
      number: 1,
      jobs: { certify: 'failure', mirror: 'skipped' },
    });
    await report(team, {
      number: 2,
      jobs: { certify: 'skipped', mirror: 'failure' },
    });
    const partial = await report(team, {
      number: 3,
      jobs: { certify: 'skipped', mirror: 'success' },
    });
    expect(partial.outcome).toMatchObject({
      action: 'hold',
      reason: 'failed_workflow_probes_pending:certify',
    });
    expect(team.issue.state.type).toBe('backlog');
    await report(team, {
      number: 4,
      jobs: { certify: 'success', mirror: 'success' },
    });
    expect(team.issue.state.type).toBe('completed');
  });

  it('does not close on a pass older than the failure', async () => {
    const team = linear();
    await report(team, { number: 5, jobs: { certify: 'failure' } });
    const late = await report(team, {
      number: 4,
      jobs: { certify: 'success' },
    });
    expect(late.outcome.action).toBe('hold');
    expect(team.issue.state.type).toBe('backlog');
  });

  it('prefers a newer failure on the issue over an older saved green', async () => {
    const team = linear();
    const green = await report(team, {
      number: 1,
      event: 'push',
      jobs: { certify: 'success' },
    });
    await report(team, {
      number: 2,
      jobs: { certify: 'failure' },
      saved: green.state,
    });
    await report(team, {
      number: 3,
      jobs: { certify: 'success' },
      saved: green.state,
    });
    expect(team.issue.state.type).toBe('completed');
  });

  it('holds an open issue that does not record which jobs failed', async () => {
    const team = linear();
    await report(team, { number: 1, jobs: { certify: 'failure' } });
    team.issue.description = team.issue.description.replace(
      /<!-- workflow-outcome-scope:.* -->/,
      ''
    );
    const held = await report(team, {
      number: 2,
      event: 'push',
      jobs: { certify: 'success' },
    });
    expect(held.outcome).toMatchObject({
      action: 'hold',
      reason: 'original_failed_probes_unknown',
    });
    expect(team.issue.state.type).toBe('backlog');

    // Once a person closes it, the unknown scope no longer blocks a pass.
    team.issue.state = STATES[1];
    const after = await report(team, {
      number: 3,
      event: 'push',
      jobs: { certify: 'success' },
      saved: held.state,
    });
    expect(after.outcome.reason).toBe('steady_green');
  });

  it('closes and saves nothing when the issue cannot be read', async () => {
    const team = linear();
    await report(team, { number: 1, jobs: { certify: 'failure' } });
    team.down = true;
    const pass = await report(team, {
      number: 2,
      jobs: { certify: 'success' },
    });
    expect(pass.outcome).toMatchObject({
      ok: true,
      action: 'hold',
      reason: 'repair_issue_unread:linear_label_search_400',
    });
    expect(pass.state).toBe('');
    expect(team.issue.state.type).toBe('backlog');
  });
});

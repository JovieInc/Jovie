import { describe, expect, it, vi } from 'vitest';
import { clearRemediationLabelCache } from '../linear-issue-intake.mjs';
import {
  AGENT_READY_LABEL,
  CLAIM_FIRST_LABEL,
  repairLabelIds,
} from '../queue-critical-repairs.mjs';
import { applyRemediationDecision } from '../remediation-signal.mjs';

const LABEL_IDS = {
  [AGENT_READY_LABEL]: 'lbl-ready',
  [CLAIM_FIRST_LABEL]: 'lbl-speed',
};

/** Linear double: labels by name, no existing issue, create succeeds. */
function linearStub(fingerprint) {
  const calls = [];
  const fetchImpl = vi.fn(async (_url, init) => {
    const payload = JSON.parse(String(init.body));
    calls.push(payload);
    const reply = data => new Response(JSON.stringify({ data }));
    const { query, variables } = payload;
    if (query.includes('FindTeamLabel')) {
      const id = LABEL_IDS[variables?.name];
      return reply({
        team: { labels: { nodes: id ? [{ id, name: variables.name }] : [] } },
      });
    }
    if (query.includes('FindIssueByFingerprint'))
      return reply({
        team: {
          states: {
            nodes: [{ id: 'st-todo', name: 'Todo', type: 'unstarted' }],
          },
          labels: {
            nodes: [{ id: 'lbl-key', name: `remediation:${fingerprint}` }],
          },
        },
        issues: { nodes: [] },
      });
    if (query.includes('FindIssueByRemediationLabel'))
      return reply({ issues: { nodes: [] } });
    if (query.includes('issueCreate'))
      return reply({
        issueCreate: {
          success: true,
          issue: { id: 'new', identifier: 'JOV-1', url: 'u' },
        },
      });
    throw new Error(`unexpected Linear query: ${query}`);
  });
  return { calls, fetchImpl };
}

async function fileRed(fingerprint, source) {
  clearRemediationLabelCache();
  const run = linearStub(fingerprint);
  const result = await applyRemediationDecision(
    { action: 'red', fingerprint },
    {
      source,
      runUrl: 'https://github.com/JovieInc/Jovie/actions/runs/1',
      apiKey: 'lin_test',
      fetchImpl: run.fetchImpl,
    }
  );
  const create = run.calls.find(call => call.query.includes('issueCreate'));
  return { result, labelIds: create?.variables?.labelIds ?? [], run };
}

describe('queue-critical repairs are claimed first (JOV-17305)', () => {
  it('files a Main Red Eject repair with agent-ready and lane:speed', async () => {
    const { result, labelIds } = await fileRed(
      'workflow-main-red-eject',
      'main-red-eject.yml'
    );
    expect(result).toMatchObject({ ok: true });
    expect(labelIds).toEqual(
      expect.arrayContaining(['lbl-ready', 'lbl-speed', 'lbl-key'])
    );
  });

  it('keeps any other repair in the ordinary remediation lane', async () => {
    const { result, labelIds, run } = await fileRed(
      'production-monitor-vercel-deploy',
      'production-continuity.yml'
    );
    expect(result).toMatchObject({ ok: true });
    expect(labelIds).toContain('lbl-ready');
    expect(labelIds).not.toContain('lbl-speed');
    expect(
      run.calls.some(call => call.variables?.name === CLAIM_FIRST_LABEL)
    ).toBe(false);
  });

  it('files the repair without labels when Linear has no key', async () => {
    expect(
      await repairLabelIds({ fingerprint: 'workflow-main-red-eject' })
    ).toEqual([]);
  });
});

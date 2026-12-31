import { describe, expect, it, vi } from 'vitest';
import { emitFactoryFailure } from '../emit-factory-failure.mjs';
import {
  buildFactoryFailure,
  defaultFactoryFailureOwner,
  defaultFactoryFailureSeverity,
  FACTORY_FAILURE_SCHEMA,
  mergeFactoryFailureOnUpdate,
  parseFactoryFailure,
  renderFactoryFailure,
  validateFactoryFailure,
} from '../factory-failure.mjs';
import { clearRemediationLabelCache } from '../linear-issue-intake.mjs';
import {
  describeRemediation,
  fileRemediationSignal,
} from '../remediation-signal.mjs';

const NOW = '2026-12-30T19:00:00.000Z';

/** @type {import('../factory-failure.mjs').FactoryFailureEvent} */
const valid = {
  schema: FACTORY_FAILURE_SCHEMA,
  source: 'heartbeat:example',
  severity: 'P1',
  owner: 'gem-ci-repair',
  link: 'https://github.com/JovieInc/Jovie/actions/runs/1',
  firstSeen: NOW,
  acked: false,
  fingerprint: 'workflow-example',
  needsTim: false,
};

/** @param {{ ok: true, event: import('../factory-failure.mjs').FactoryFailureEvent } | { ok: false, reason: string }} result */
function invalidReason(result) {
  expect(result.ok).toBe(false);
  if (result.ok !== false) throw new Error('expected invalid factory failure');
  return result.reason;
}

describe('validateFactoryFailure', () => {
  it('accepts a complete event, including an unknown source', () => {
    expect(validateFactoryFailure(valid)).toEqual({ ok: true, event: valid });
  });

  it('rejects a missing required field', () => {
    expect(
      invalidReason(validateFactoryFailure({ ...valid, source: '' }))
    ).toBe('source');
    expect(
      invalidReason(validateFactoryFailure({ ...valid, severity: 'P9' }))
    ).toBe('severity');
    expect(
      invalidReason(validateFactoryFailure({ ...valid, acked: 'no' }))
    ).toBe('acked');
    expect(
      invalidReason(validateFactoryFailure({ ...valid, firstSeen: 'today' }))
    ).toBe('firstSeen');
  });
});

describe('buildFactoryFailure', () => {
  it('fills defaults for an existing remediation source', () => {
    const built = buildFactoryFailure({
      fingerprint: 'production-monitor-vercel-deploy',
      source: 'production-release.yml',
      runUrl: 'https://example.test/run',
      now: NOW,
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.event).toMatchObject({
      schema: FACTORY_FAILURE_SCHEMA,
      severity: 'P0',
      owner: 'symphony-release',
      firstSeen: NOW,
      acked: false,
      link: 'https://example.test/run',
    });
    expect(defaultFactoryFailureSeverity('workflow-ci', 'ci.yml')).toBe('P1');
    expect(defaultFactoryFailureOwner('main-health.yml')).toBe('summer');
  });
});

describe('parseFactoryFailure', () => {
  it('round-trips the rendered block', () => {
    const body = `Source-workflow: ci.yml\n${renderFactoryFailure(valid)}`;
    expect(parseFactoryFailure(body)).toEqual({ ok: true, event: valid });
  });
});

describe('mergeFactoryFailureOnUpdate', () => {
  it('does not truncate prose that mentions the factory heading before the contract block', () => {
    const prose =
      'Run log shows a nested heading:\n\n## Factory failure\nnot the contract block\n\n';
    const previousEvent = {
      ...valid,
      firstSeen: '2026-12-29T00:00:00.000Z',
      acked: true,
    };
    const body = `${prose}${renderFactoryFailure(previousEvent)}`;
    const next = renderFactoryFailure({
      ...valid,
      firstSeen: '2026-12-31T00:00:00.000Z',
      acked: false,
    });
    const merged = mergeFactoryFailureOnUpdate(body, next);
    expect(merged).toContain('not the contract block');
    const parsed = parseFactoryFailure(merged);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.event.firstSeen).toBe('2026-12-29T00:00:00.000Z');
    expect(parsed.event.acked).toBe(true);
  });

  it('keeps first-seen and an existing ack', () => {
    const previous = renderFactoryFailure({
      ...valid,
      firstSeen: '2026-12-29T00:00:00.000Z',
      acked: true,
    });
    const next = renderFactoryFailure({
      ...valid,
      firstSeen: NOW,
      acked: false,
    });
    const merged = parseFactoryFailure(
      mergeFactoryFailureOnUpdate(previous, next)
    );
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;
    expect(merged.event.firstSeen).toBe('2026-12-29T00:00:00.000Z');
    expect(merged.event.acked).toBe(true);
  });
});

describe('describeRemediation', () => {
  it('stamps the factory failure contract on the repair issue', () => {
    const body = describeRemediation({
      fingerprint: 'workflow-automation-liveness',
      source: 'automation-liveness.yml',
      runUrl: 'https://github.com/JovieInc/Jovie/actions/runs/1',
      detail: 'red',
      now: NOW,
    });
    const parsed = parseFactoryFailure(body);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.event).toMatchObject({
      source: 'automation-liveness.yml',
      severity: 'P1',
      owner: 'gem-ci-repair',
      link: 'https://github.com/JovieInc/Jovie/actions/runs/1',
      firstSeen: NOW,
      acked: false,
      fingerprint: 'workflow-automation-liveness',
    });
  });
});

describe('emitFactoryFailure', () => {
  it('fails closed on an invalid event and does not call Linear', async () => {
    const fetchImpl = vi.fn();
    await expect(
      emitFactoryFailure({ schema: FACTORY_FAILURE_SCHEMA }, { fetchImpl })
    ).resolves.toMatchObject({
      ok: false,
      reason: 'invalid_factory_failure:source',
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('files a validating foreign source through the remediation writer', async () => {
    clearRemediationLabelCache();
    const calls = [];
    const fetchImpl = vi.fn(async (_url, init) => {
      const payload = JSON.parse(String(init.body));
      calls.push(payload);
      const reply = data => new Response(JSON.stringify({ data }));
      if (payload.query.includes('FindTeamLabel')) {
        return reply({
          team: {
            labels: { nodes: [{ id: 'lbl-ready', name: 'agent-ready' }] },
          },
        });
      }
      if (payload.query.includes('FindIssueByFingerprint')) {
        return reply({
          team: {
            states: {
              nodes: [
                { id: 'st-todo', name: 'Todo', type: 'unstarted' },
                { id: 'st-backlog', name: 'Backlog', type: 'backlog' },
              ],
            },
            labels: {
              nodes: [{ id: 'lbl-key', name: 'remediation:workflow-example' }],
            },
          },
          issues: { nodes: [] },
        });
      }
      if (payload.query.includes('FindIssueByRemediationLabel')) {
        return reply({ issues: { nodes: [] } });
      }
      if (payload.query.includes('issueCreate')) {
        return reply({
          issueCreate: {
            success: true,
            issue: { id: 'new', identifier: 'JOV-1', url: 'u' },
          },
        });
      }
      throw new Error(`unexpected Linear query: ${payload.query}`);
    });

    const result = await emitFactoryFailure(valid, {
      apiKey: 'k',
      fetchImpl,
      now: NOW,
    });
    expect(result.ok).toBe(true);
    const created = calls.find(call => call.query.includes('issueCreate'));
    expect(created?.variables?.description).toContain(FACTORY_FAILURE_SCHEMA);
    expect(created?.variables?.description).toContain('heartbeat:example');
  });

  it('keeps first-seen and ack when a red remediation updates the Linear issue', async () => {
    clearRemediationLabelCache();
    const previous = describeRemediation({
      fingerprint: 'workflow-example',
      source: 'heartbeat:example',
      runUrl: valid.link,
      detail: 'first red',
      factoryFailure: {
        ...valid,
        firstSeen: '2026-12-29T00:00:00.000Z',
        acked: true,
      },
    });
    const calls = [];
    const fetchImpl = vi.fn(async (_url, init) => {
      const payload = JSON.parse(String(init.body));
      calls.push(payload);
      const reply = data => new Response(JSON.stringify({ data }));
      if (payload.query.includes('FindTeamLabel')) {
        return reply({
          team: {
            labels: { nodes: [{ id: 'lbl-ready', name: 'agent-ready' }] },
          },
        });
      }
      if (payload.query.includes('FindIssueByFingerprint')) {
        return reply({
          team: {
            states: {
              nodes: [
                { id: 'st-todo', name: 'Todo', type: 'unstarted' },
                { id: 'st-backlog', name: 'Backlog', type: 'backlog' },
              ],
            },
            labels: {
              nodes: [{ id: 'lbl-key', name: 'remediation:workflow-example' }],
            },
          },
          issues: {
            nodes: [
              {
                id: 'old',
                identifier: 'JOV-2',
                url: 'u',
                title: 'P0: workflow-example is red (workflow-example)',
                description: previous,
                state: { id: 'st-todo', name: 'Todo', type: 'unstarted' },
                labels: {
                  nodes: [
                    { id: 'lbl-key', name: 'remediation:workflow-example' },
                  ],
                },
              },
            ],
          },
        });
      }
      if (payload.query.includes('issueUpdate')) {
        return reply({
          issueUpdate: {
            success: true,
            issue: { id: 'old', identifier: 'JOV-2', url: 'u' },
          },
        });
      }
      throw new Error(`unexpected Linear query: ${payload.query}`);
    });

    const result = await fileRemediationSignal({
      fingerprint: 'workflow-example',
      source: 'heartbeat:example',
      runUrl: valid.link,
      detail: 'still red',
      now: NOW,
      apiKey: 'k',
      fetchImpl,
    });
    expect(result.ok).toBe(true);
    const updated = calls.find(call => call.query.includes('issueUpdate'));
    const parsed = parseFactoryFailure(updated?.variables?.input?.description);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.event.firstSeen).toBe('2026-12-29T00:00:00.000Z');
    expect(parsed.event.acked).toBe(true);
  });
});

import { describe, expect, it, vi } from 'vitest';
import {
  remediationKey,
  upsertLinearIssueByTitleFingerprint,
} from '../linear-issue-intake.mjs';
import { describeRemediation } from '../remediation-signal.mjs';

const fingerprint = 'obs-fp-abc123';

describe('upsertLinearIssueByTitleFingerprint factory-failure reopen', () => {
  it('drops stale factory-failure state when a Done remediation reopens', async () => {
    const labelName = remediationKey(fingerprint);
    const team = {
      states: {
        nodes: [
          { id: 'todo-state', name: 'Todo', type: 'unstarted' },
          { id: 'backlog-state', name: 'Backlog', type: 'backlog' },
        ],
      },
      labels: { nodes: [{ id: 'label-1', name: labelName }] },
    };
    const closedBody = describeRemediation({
      fingerprint,
      source: 'ci.yml',
      runUrl: 'https://example.test/run/1',
      detail: 'was green',
      factoryFailure: {
        schema: 'jovie.factory-failure/v1',
        source: 'ci.yml',
        severity: 'P1',
        owner: 'gem-ci-repair',
        link: 'https://example.test/run/1',
        firstSeen: '2026-12-20T00:00:00.000Z',
        acked: true,
        fingerprint,
        needsTim: false,
      },
    });
    const freshBody = describeRemediation({
      fingerprint,
      source: 'ci.yml',
      runUrl: 'https://example.test/run/2',
      detail: 'red again',
      now: '2026-12-31T12:00:00.000Z',
    });
    let updateDescription;
    const fetchImpl = vi.fn(async (_url, init) => {
      const payload = JSON.parse(String(init.body));
      if (payload.query.includes('FindIssueByFingerprint')) {
        return new Response(
          JSON.stringify({
            data: {
              team,
              issues: {
                nodes: [
                  {
                    id: 'lin-done',
                    identifier: 'JOV-9999',
                    url: 'u',
                    title: `Red (${fingerprint})`,
                    description: closedBody,
                    state: { id: 'st-done', name: 'Done', type: 'completed' },
                    labels: { nodes: [{ id: 'label-1', name: labelName }] },
                  },
                ],
              },
            },
          })
        );
      }
      if (payload.query.includes('issueUpdate')) {
        updateDescription = payload.variables?.input?.description;
        return new Response(
          JSON.stringify({
            data: {
              issueUpdate: {
                success: true,
                issue: { id: 'lin-done', identifier: 'JOV-9999', url: 'u' },
              },
            },
          })
        );
      }
      throw new Error(payload.query.slice(0, 80));
    });
    await expect(
      upsertLinearIssueByTitleFingerprint({
        fingerprint,
        title: `Red (${fingerprint})`,
        description: freshBody,
        createStateName: 'Todo',
        reopenTerminal: true,
        apiKey: 'k',
        fetchImpl,
      })
    ).resolves.toMatchObject({ ok: true, reopened: true });
    expect(updateDescription).toBe(freshBody);
    expect(updateDescription).toContain('"acked": false');
    expect(updateDescription).toContain('2026-12-31T12:00:00.000Z');
    expect(updateDescription).not.toContain('2026-12-20T00:00:00.000Z');
  });
});

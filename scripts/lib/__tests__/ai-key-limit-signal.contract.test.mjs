import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  fileKeyLimitSignals,
  keyLimitFingerprint,
  keyLimitSignals,
} from '../../ai-key-limit-signal.mjs';
import { evaluateKeyLimits } from '../ai-key-limits.mjs';
import { evaluateRouting } from '../ai-routing-drift.mjs';

const spend = {
  providers: [
    {
      id: 'gateway-key-jovie-production',
      gatewayKeyName: 'Jovie_Production',
      cap: { amountUsd: 20, period: 'month' },
    },
  ],
};
const routing = { callers: [], gatewayUsdPerDayMax: {} };
const row = (key, cost) => ({ api_key_name: key, total_cost: cost });
const keyFindings = result =>
  result.findings.filter(f => f.type.startsWith('key-limit'));

/** A run of the drift check: red on unrelated drift, Jovie_Production at 85%. */
function receipt(checkedAt, monthUsd = 17) {
  const result = evaluateRouting({
    routing,
    keyRows: [row('Jovie_Production', 0.1)],
    modelRows: [],
    days: 1,
    health: { 'summer-workers-ai': 'http-404' },
  });
  const keyLimits = evaluateKeyLimits({
    spend,
    monthRows: [row('Jovie_Production', monthUsd)],
  });
  return {
    ...result,
    findings: [...result.findings, ...keyLimits.findings],
    keyLimits: keyLimits.limits,
    checkedAt,
  };
}

/** Linear with the issue search, label and create calls the dedup path makes. */
function fakeLinear() {
  const issues = [];
  const fetchImpl = async (_url, init) => {
    const { query, variables } = JSON.parse(String(init.body));
    const reply = data => new Response(JSON.stringify({ data }));
    if (query.includes('FindIssueByFingerprint'))
      return reply({
        team: {
          states: {
            nodes: [{ id: 'backlog', name: 'Backlog', type: 'backlog' }],
          },
          labels: { nodes: [] },
        },
        issues: {
          nodes: issues.filter(i => i.title.includes(variables.fingerprint)),
        },
      });
    if (query.includes('FindIssueByRemediationLabel'))
      return reply({
        issues: {
          nodes: issues.filter(i =>
            i.labels.nodes.some(l => l.name === variables.labelName)
          ),
        },
      });
    if (query.includes('issueLabelCreate'))
      return reply({
        issueLabelCreate: {
          success: true,
          issueLabel: { id: `label-${variables.name}`, name: variables.name },
        },
      });
    if (query.includes('issueCreate')) {
      const issue = {
        id: `issue-${issues.length + 1}`,
        identifier: `JOV-${issues.length + 1}`,
        url: '',
        title: variables.title,
        description: variables.description,
        priority: variables.priority,
        state: { id: 'backlog', name: 'Backlog', type: 'backlog' },
        labels: {
          nodes: (variables.labelIds ?? []).map(id => ({
            id,
            name: id.replace(/^label-/u, ''),
          })),
        },
      };
      issues.push(issue);
      return reply({ issueCreate: { success: true, issue } });
    }
    throw new Error(`unexpected Linear call: ${query.slice(0, 80)}`);
  };
  return { issues, fetchImpl };
}

describe('monthly Gateway key limits', () => {
  const evaluate = (monthRows, extra = {}) =>
    evaluateKeyLimits({ spend, monthRows, ...extra });

  it('passes under 80%, warns at 80% and fails at 100% of the limit', () => {
    expect(keyFindings(evaluate([row('Jovie_Production', 15.9)]))).toEqual([]);
    const near = evaluate([row('Jovie_Production', 16)]);
    expect(keyFindings(near)).toEqual([
      expect.objectContaining({ severity: 'medium', type: 'key-limit-near' }),
    ]);
    expect(near.limits[0]).toMatchObject({ percent: 80, status: 'near' });
    expect(keyFindings(evaluate([row('Jovie_Production', 20)]))).toEqual([
      expect.objectContaining({ severity: 'high', type: 'key-limit-reached' }),
    ]);
  });

  it('says an unread report or a limited key missing from it is unchecked, never fine', () => {
    const unread = evaluate([], { readError: 'HTTP 503' });
    expect(keyFindings(unread)).toEqual([
      expect.objectContaining({ severity: 'high', type: 'key-limit-unread' }),
    ]);
    expect(unread.limits[0]).toMatchObject({
      status: 'unread',
      spentUsd: null,
    });
    const missing = evaluate([row('capy-token', 3)]);
    expect(keyFindings(missing)).toEqual([
      expect.objectContaining({
        type: 'key-limit-missing',
        subject: 'Jovie_Production',
      }),
    ]);
    expect(missing.limits[0]).toMatchObject({
      status: 'missing',
      spentUsd: null,
    });
  });

  it('fails when spend.json names no key limit at all', () => {
    expect(keyFindings(evaluate([], { spend: { providers: [] } }))).toEqual([
      expect.objectContaining({
        severity: 'high',
        type: 'key-limit-undeclared',
      }),
    ]);
  });

  it('names the shared Vercel OIDC sign-in key as Warden and Summer traffic, not one project', () => {
    const live = JSON.parse(
      readFileSync(
        new URL('../../../apps/web/lib/ai/routing.json', import.meta.url),
        'utf8'
      )
    );
    const result = evaluateRouting({
      routing: live,
      keyRows: [{ total_cost: 2 }],
      modelRows: [],
      days: 1,
      health: {},
    });
    expect(
      result.findings.find(f => f.type === 'gateway-over-ceiling')?.message
    ).toMatch(
      /^Vercel OIDC sign-in traffic .*mostly Warden, also Summer.* over the \$0\.9\/day/u
    );
  });
});

describe('ai-key-limit-signal', () => {
  const file = (linear, checkedAt, monthUsd) =>
    fileKeyLimitSignals({
      receipt: receipt(checkedAt, monthUsd),
      apiKey: 'lin-test',
      fetchImpl: linear.fetchImpl,
    });

  it('files exactly one signal for a key at 80% while the drift job is already red', async () => {
    const red = receipt('2026-12-23T14:07:00Z');
    expect(red.findings.some(f => f.severity === 'high')).toBe(true);
    const linear = fakeLinear();
    const results = await file(linear, '2026-12-23T14:07:00Z');
    expect(results).toEqual([
      expect.objectContaining({ ok: true, action: 'created' }),
    ]);
    expect(linear.issues).toHaveLength(1);
    expect(linear.issues[0].title).toContain(
      keyLimitFingerprint('Jovie_Production', 'near', '2026-12')
    );
    expect(linear.issues[0].labels.nodes[0].name).toBe(
      'remediation:ai-gateway-key-limit-jovie-production-near-2026-12'
    );
  });

  it('gives no second signal in the same month, even after the issue is closed', async () => {
    const linear = fakeLinear();
    await file(linear, '2026-12-23T14:07:00Z');
    linear.issues[0].state = { id: 'done', name: 'Done', type: 'completed' };
    const again = await file(linear, '2026-12-24T14:07:00Z', 18);
    expect(again).toEqual([
      expect.objectContaining({ ok: true, action: 'unchanged' }),
    ]);
    expect(linear.issues).toHaveLength(1);
    expect(linear.issues[0].state.type).toBe('completed');
  });

  it('gives a new signal in a new month', async () => {
    const linear = fakeLinear();
    await file(linear, '2026-12-23T14:07:00Z');
    await file(linear, '2027-01-26T14:07:00Z');
    expect(linear.issues.map(i => i.labels.nodes[0].name)).toEqual([
      'remediation:ai-gateway-key-limit-jovie-production-near-2026-12',
      'remediation:ai-gateway-key-limit-jovie-production-near-2027-01',
    ]);
  });

  it('files the 100% level as its own signal and nothing under 80%', () => {
    expect(keyLimitSignals(receipt('2026-12-23T14:07:00Z', 21))).toEqual([
      expect.objectContaining({
        fingerprint: 'ai-gateway-key-limit-jovie-production-reached-2026-12',
        priority: 2,
      }),
    ]);
    expect(keyLimitSignals(receipt('2026-12-23T14:07:00Z', 10))).toEqual([]);
  });
});

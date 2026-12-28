import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NEEDS_TIM_DECISION_REQUEST_LABELS } from '../../../apps/web/lib/ovie/needs-tim-labels.mjs';
import { buildPsqlArgs } from '../../db/prod-read.mjs';
import {
  CAPY_UNMEASURED,
  collectCi,
  collectLinear,
} from '../../inbox-coverage.mjs';
import {
  computeInboxCoverage,
  coverageWindow,
  fromDatabaseExport,
  inboxCoverageExportSql,
  LINEAR_NEEDS_TIM_LABELS,
  linearNeedsTimRequest,
} from '../inbox-coverage.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = () =>
  JSON.parse(
    readFileSync(join(here, 'fixtures/inbox-coverage-snapshot.json'), 'utf8')
  );

describe('computeInboxCoverage', () => {
  it('scores each request against the five-minute appearance budget', () => {
    const report = computeInboxCoverage(fixture());
    expect(report.sources.summer).toMatchObject({
      requests: 4,
      covered: 2,
      late: 1,
      missing: 1,
      resolvedBeforeAppearing: 1,
      coverage: 0.5,
    });
    expect(report.sources.linear).toMatchObject({
      requests: 1,
      covered: 1,
      coverage: 1,
    });
    expect(report.coverage).toMatchObject({
      slice1: 0.6,
      slice1Requests: 5,
      slice1Covered: 3,
      measured: 0.5,
      measuredRequests: 6,
    });
    expect(report.gate).toMatchObject({ min: 0.9, pass: false });
  });

  it('never covers a source the approval contract has no source for', () => {
    const report = computeInboxCoverage(fixture());
    expect(report.sources.ci).toMatchObject({
      inboxSource: null,
      requests: 1,
      missing: 1,
      coverage: 0,
    });
  });

  it('lists an unmeasured source with what is missing and keeps it out of coverage', () => {
    const report = computeInboxCoverage(fixture());
    expect(report.sources.capy.status).toBe('unmeasured');
    expect(report.unmeasured).toEqual([
      expect.objectContaining({
        source: 'capy',
        missing: 'a read-only Capy API credential',
      }),
      expect.objectContaining({ source: 'claude', reason: 'not collected' }),
    ]);
  });

  it('scores bridged questions once from original timestamps, never from proxy filing time', () => {
    const input = fixture();
    const createdAt = '2026-12-02T10:00:00.000Z';
    const requests = ['linear', 'capy', 'ci', 'claude'].map(source => ({
      sourceRef: `${source}-ref`,
      createdAt,
    }));
    input.sources.summer.requests = [];
    input.sources.linear.requests = [requests[0]];
    input.inboxItems = [
      {
        itemId: 'linear',
        source: 'linear',
        sourceRef: 'linear-ref',
        openedAt: createdAt,
        state: 'open',
      },
    ];
    for (const [i, source] of ['capy', 'ci', 'claude'].entries()) {
      const request = requests[i + 1];
      input.sources[source] = { status: 'measured', requests: [request] };
      const issue = linearNeedsTimRequest({
        id: `mirror-${source}`,
        identifier: `JOV-${i + 1}`,
        createdAt: '2026-12-02T10:04:59.000Z',
        description: `<!-- ovie-ask:${source}:${request.sourceRef} -->`,
        labels: { nodes: [{ name: 'needs-tim' }] },
      });
      input.sources.linear.requests.push(issue);
      input.inboxItems.push({
        itemId: source,
        source: 'linear',
        sourceRef: issue.sourceRef,
        openedAt: '2026-12-02T10:05:00.000Z',
        state: 'open',
      });
    }
    const report = computeInboxCoverage(input);
    expect(report.coverage).toMatchObject({
      measuredRequests: 4,
      measuredCovered: 4,
      slice1Requests: 1,
    });
    expect(report.gate.pass).toBe(true);
    input.inboxItems[1].openedAt = '2026-12-02T10:05:00.001Z';
    const late = computeInboxCoverage(input);
    expect(late.sources.capy).toMatchObject({ late: 1, covered: 0 });
    expect(late.gate.pass).toBe(false);
    input.sources.claude = { status: 'unmeasured' };
    input.inboxItems[1].openedAt = createdAt;
    expect(computeInboxCoverage(input).gate.pass).toBe(false);
  });

  it('counts overlapping items for one ask as duplicates and stale open items as lost', () => {
    const { guards } = computeInboxCoverage(fixture());
    expect(guards).toMatchObject({
      itemsOpenedInWindow: 5,
      duplicateItems: 1,
      lostItems: 1,
      expiredItems: 1,
    });
    expect(guards.itemCreatedToDecidedSeconds).toEqual({
      n: 2,
      p50: 600,
      p95: 1800,
    });
  });

  it('is replayable: input order and reruns never change the report', () => {
    const shuffled = fixture();
    shuffled.inboxItems.reverse();
    shuffled.sources.summer.requests.reverse();
    expect(computeInboxCoverage(shuffled)).toEqual(
      computeInboxCoverage(fixture())
    );
  });

  it('refuses a snapshot observed before the window has had its budget', () => {
    const early = { ...fixture(), observedAt: '2026-12-08T00:04:59.000Z' };
    expect(() => computeInboxCoverage(early)).toThrow(/appearance budget/);
  });
});

describe('collectors', () => {
  it('exports ids and timestamps through one read-only statement', () => {
    const sql = inboxCoverageExportSql({
      ...coverageWindow('2026-12-08T00:00:00Z'),
      observedAt: '2026-12-08T01:00:00Z',
    });
    expect(() =>
      buildPsqlArgs('postgres://ep-a-pooler.example/db', sql)
    ).not.toThrow();
    expect(sql).not.toMatch(/title|body|payload|recommendation/);
  });

  it('normalizes Postgres timestamps from the export', () => {
    const parts = fromDatabaseExport({
      summerCards: [
        {
          id: 'sc_1',
          createdAt: '2026-12-02T10:00:00.000Z',
          decidedAt: null,
          resolution: null,
        },
      ],
      inboxItems: [
        {
          itemId: 'i1',
          source: 'summer',
          sourceRef: 'sc_1',
          dedupeKey: 'apv',
          state: 'open',
          openedAt: '2026-12-02T10:01:00.0765+00:00',
          decidedAt: null,
        },
      ],
    });
    expect(parts.inboxItems[0].openedAt).toBe('2026-12-02T10:01:00.076Z');
    expect(parts.summer.requests[0]).toMatchObject({
      sourceRef: 'sc_1',
      resolvedAt: null,
    });
  });

  it('dates a Linear request from the first needs-Tim label it gained', () => {
    const request = linearNeedsTimRequest({
      id: 'uuid-1',
      identifier: 'JOV-9',
      createdAt: '2026-11-01T00:00:00.000Z',
      completedAt: null,
      canceledAt: '2026-12-03T00:00:00.000Z',
      labels: { nodes: [{ name: 'tim-action-required' }] },
      history: {
        nodes: [
          {
            createdAt: '2026-12-02T00:00:00.000Z',
            addedLabels: [{ name: 'tim-action-required' }],
          },
          {
            createdAt: '2026-11-15T00:00:00.000Z',
            addedLabels: [{ name: 'bug' }],
          },
        ],
      },
    });
    expect(request).toEqual({
      sourceRef: 'uuid-1',
      aliases: ['JOV-9'],
      createdAt: '2026-12-02T00:00:00.000Z',
      resolvedAt: '2026-12-03T00:00:00.000Z',
    });
    expect(
      linearNeedsTimRequest({ labels: { nodes: [{ name: 'bug' }] } })
    ).toBeNull();
  });

  it('counts the needs-tim label the founder inbox producer watches', () => {
    expect(LINEAR_NEEDS_TIM_LABELS).toBe(NEEDS_TIM_DECISION_REQUEST_LABELS);
    expect(LINEAR_NEEDS_TIM_LABELS).toEqual([
      'needs-tim',
      'quality-gap:needs-tim',
      'tim-action-required',
    ]);
    for (const name of [
      'needs-human-decision',
      'human-review-required',
      'tim-hold',
      'no-auto',
      'do-not-merge',
    ])
      expect(
        linearNeedsTimRequest({ labels: { nodes: [{ name }] } })
      ).toBeNull();
    expect(
      linearNeedsTimRequest({
        id: 'uuid-2',
        identifier: 'JOV-10',
        createdAt: '2026-12-01T00:00:00.000Z',
        completedAt: null,
        canceledAt: null,
        labels: { nodes: [{ name: 'needs-tim' }] },
        history: {
          nodes: [
            {
              createdAt: '2026-12-04T00:00:00.000Z',
              addedLabels: [{ name: 'needs-tim' }],
            },
          ],
        },
      })
    ).toEqual({
      sourceRef: 'uuid-2',
      aliases: ['JOV-10'],
      createdAt: '2026-12-04T00:00:00.000Z',
      resolvedAt: null,
    });
  });

  it('reads CI gates from reviewer-protected deployments and runs awaiting approval', async () => {
    const gh = async path => {
      if (path.endsWith('/environments?per_page=100'))
        return {
          environments: [
            {
              name: 'Production',
              protection_rules: [{ type: 'required_reviewers' }],
            },
            { name: 'Preview', protection_rules: [] },
          ],
        };
      if (path.includes('/deployments?'))
        return [
          { id: 7, created_at: '2026-12-02T00:00:00Z' },
          { id: 6, created_at: '2026-11-01T00:00:00Z' },
        ];
      return { workflow_runs: [{ id: 9, created_at: '2026-12-03T00:00:00Z' }] };
    };
    const ci = await collectCi({
      ...coverageWindow('2026-12-08T00:00:00Z'),
      repos: ['o/r'],
      gh,
    });
    expect(ci.requests.map(request => request.sourceRef)).toEqual([
      'o/r#deployment:7',
      'o/r#run:9',
    ]);
    expect(
      await collectCi({
        start: 'a',
        end: 'b',
        repos: ['o/r'],
        gh: async () => {
          throw new Error('HTTP 403');
        },
      })
    ).toMatchObject({ status: 'unmeasured' });
  });

  it('pages Linear through the shared client and keeps only window requests out of compute', async () => {
    const pages = [
      {
        issues: {
          pageInfo: { hasNextPage: true, endCursor: 'c1' },
          nodes: [
            {
              id: 'u2',
              identifier: 'JOV-2',
              createdAt: '2026-12-05T00:00:00.000Z',
              completedAt: null,
              canceledAt: null,
              labels: { nodes: [{ name: 'tim-action-required' }] },
              history: { nodes: [] },
            },
          ],
        },
      },
      {
        issues: {
          pageInfo: { hasNextPage: false, endCursor: null },
          nodes: [
            {
              id: 'u1',
              identifier: 'JOV-1',
              createdAt: '2026-12-04T00:00:00.000Z',
              completedAt: null,
              canceledAt: null,
              labels: { nodes: [{ name: 'bug' }] },
              history: { nodes: [] },
            },
          ],
        },
      },
    ];
    const calls = [];
    const linear = {
      graphql: async (_query, variables, options) => {
        calls.push({ after: variables.after, priority: options.priority });
        return pages.shift();
      },
    };
    const result = await collectLinear({
      start: '2026-12-01T00:00:00.000Z',
      linear,
    });
    expect(calls).toEqual([
      { after: null, priority: 'report' },
      { after: 'c1', priority: 'report' },
    ]);
    expect(result).toMatchObject({ status: 'measured' });
    expect(result.requests.map(request => request.aliases[0])).toEqual([
      'JOV-2',
    ]);
    expect(
      await collectLinear({ start: 'x', apiKey: '', linear: null })
    ).toMatchObject({
      status: 'unmeasured',
    });
  });

  it('keeps Capy asks unmeasured with the missing credential named', () => {
    expect(CAPY_UNMEASURED).toMatchObject({ status: 'unmeasured' });
    expect(CAPY_UNMEASURED.missing).toMatch(/credential/);
  });
});

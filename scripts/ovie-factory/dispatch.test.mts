import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { load } from 'js-yaml';
import { ApiError } from '../../packages/api-client/client.ts';
import {
  createLinearClient,
  type LinearClient,
} from '../../packages/api-client/linear.ts';
import { MemoryLedgerStore } from '../../packages/api-client/store.ts';
import type { CreditGate } from './capy-credit-gate.mts';
import { creditGateFromProbe } from './capy-credit-gate.mts';
import { actionNotice, dispatch, type Issue } from './dispatch.mts';
import { alert, missedFailure, stale } from './watch.mts';

const delegate = { id: 'd8cbf2f3-6b61-4956-be72-744ba96d8e76' };

test('heartbeat finds a missed failure even after recovery and does not repeat the incident write', async () => {
  const run = {
    id: 123,
    display_title: 'Ovie dispatch live',
    updated_at: '2026-12-13T20:00:00Z',
    conclusion: 'failure',
  };
  const now = Date.parse(run.updated_at) + 60000;
  assert.equal(
    missedFailure([{ ...run, id: 124, conclusion: 'success' }, run], now)?.id,
    123
  );
  assert.equal(missedFailure([run], now + 3600000), undefined);
  const url = 'https://github.com/JovieInc/Jovie/actions/runs/123';
  await alert(
    fake(query => {
      assert.match(query, /query Incident/);
      return { issues: { nodes: [{ description: `[${url}](<${url}>)` }] } };
    }),
    `Dispatch run failed or was cancelled: ${url}`
  );
});

test('a bot-triggered run alerts locally without a workflow_run delivery', () => {
  const workflow = load(
    readFileSync('.github/workflows/ovie-dispatch.yml', 'utf8')
  ) as {
    jobs: {
      dispatch: {
        steps: { if?: string; run?: string; env?: Record<string, string> }[];
      };
    };
  };
  const last = workflow.jobs.dispatch.steps.at(-1);
  assert.equal(last?.if, 'failure()');
  assert.equal(last.run, 'node scripts/ovie-factory/watch.mts');
  assert.equal(last.env?.FAILED_RUN, '${{ github.run_id }}');
});

test('scan errors report safe diagnostics without fabricating zero workload', async () => {
  let receipt = '';
  await assert.rejects(
    dispatch(
      fake(() => {
        throw new ApiError('shed', 'linear', 'sensitive detail', {
          status: 429,
        });
      }),
      true,
      s => {
        receipt = s;
      }
    )
  );
  assert.match(receipt, /scan failed.*shed.*429/);
  assert.doesNotMatch(receipt, /sensitive detail|jovie-web/);
});

test('a scan shed after page one reports the request reserve, not an HTTP failure', async () => {
  let requests = 0;
  let receipt = '';
  const client = createLinearClient({
    identity: 'fixture',
    authorization: () => 'fixture',
    legacyStateRoot: null,
    store: new MemoryLedgerStore(),
    now: () => 1000,
    fetch: async () => {
      requests++;
      return Response.json(
        { data: page([issue(1)], 'next') },
        {
          headers: {
            'x-ratelimit-requests-limit': '2500',
            'x-ratelimit-requests-remaining': '625',
            'x-ratelimit-requests-reset': '61000',
          },
        }
      );
    },
  });
  await assert.rejects(
    dispatch(client, false, summary => {
      receipt = summary;
    }),
    { kind: 'shed' }
  );
  assert.equal(requests, 1);
  assert.match(receipt, /shed \(no HTTP status, budget-reserve:requests\)/);
  assert.match(receipt, /Lane counts unavailable. No delegations attempted/);
  assert.doesNotMatch(receipt, /JOV-1|jovie-web/);
});

test('the watchdog identifies completed failures by workflow path despite a dynamic run name', () => {
  const workflow = load(
    readFileSync('.github/workflows/ovie-watch.yml', 'utf8')
  ) as { jobs: { watch: { if: string } } };
  const condition = workflow.jobs.watch.if;
  assert.ok(
    condition.includes(
      "github.event.workflow_run.path == '.github/workflows/ovie-dispatch.yml' && github.event.action == 'completed' && github.event.workflow_run.conclusion != 'success'"
    )
  );
  assert.doesNotMatch(condition, /workflow_run\.name/);
});
function issue(
  n: number,
  tag = 'agent-ready',
  overrides: Partial<Issue> = {}
): Issue {
  return {
    id: String(n),
    identifier: `JOV-${n}`,
    title: 'Task',
    description: null,
    project: null,
    assignee: null,
    team: { key: 'JOV' },
    state: { type: 'unstarted' },
    priority: 0,
    createdAt: '2026-12-01',
    delegate: null,
    labels: {
      nodes: [{ name: 'agent-ready' }, { name: tag }],
      pageInfo: { hasNextPage: false },
    },
    ...overrides,
  };
}
function fake(
  graphql: (query: string, vars: Record<string, unknown>) => unknown
) {
  return { graphql } as LinearClient;
}
function page(nodes: Issue[], endCursor: string | null = null) {
  return {
    issues: { nodes, pageInfo: { hasNextPage: !!endCursor, endCursor } },
  };
}

test('dry run counts later pages, protects all lanes and orders by priority then age and ID', async () => {
  const first = [
    issue(1),
    issue(2),
    issue(3),
    issue(4, 'area:infra'),
    issue(5, 'pen'),
    issue(6, 'repo:summer-config'),
    issue(7, 'agent-ready', { team: { key: 'LYB' } }),
    issue(8, 'agent-ready', { priority: 1 }),
  ];
  const second = [
    issue(9, 'agent-ready', { delegate }),
    issue(10, 'agent-ready', { delegate, state: { type: 'started' } }),
  ];
  const client = fake((query, { after }) => {
    assert.match(query, /query Dispatch/);
    return after ? page(second) : page(first, 'next');
  });
  await dispatch(client, false, summary => {
    assert.match(summary, /jovie-web \| 3 \| 2 \| 4 \| JOV-8 /);
    for (const [index, name] of [
      'ops-infra',
      'design-pen',
      'summer',
      'lyb-ios',
    ].entries())
      assert.ok(summary.includes(`${name} | 3 | 0 | 1 | JOV-${index + 4} `));
  });
});

test('live rechecks holds, excludes unsafe assignments, and never overwrites a new delegate', async () => {
  const issues = [
    issue(1, 'needs-human-decision'),
    issue(2, 'area:outbound'),
    issue(3, 'money'),
    issue(4, 'agent-ready', {
      assignee: { name: 'Secrets', displayName: 'ops' },
    }),
    issue(5, 'agent-ready', { delegate: { id: 'other' } }),
    issue(6),
    issue(7),
    issue(8),
    issue(9),
    issue(10, 'agent-ready', { description: 'Send an email' }),
    issue(11, 'agent-ready', { state: { type: 'started' } }),
    issue(12, 'agent-ready', { team: { key: 'SYM' } }),
    issue(13, 'agent-ready', {
      labels: { nodes: [], pageInfo: { hasNextPage: false } },
    }),
  ];
  const writes: unknown[] = [];
  const client = fake((query, vars) => {
    if (query.includes('query Dispatch')) return page(issues);
    if (query.includes('query Check')) {
      if (vars.id === '6') return { issue: issue(6, 'needs-human-decision') };
      if (vars.id === '7')
        return { issue: issue(7, 'agent-ready', { delegate }) };
      return { issue: issues.find(i => i.id === vars.id) };
    }
    writes.push(vars);
    return { issueUpdate: { success: true, issue: { delegate } } };
  });
  await dispatch(client, true, () => {});
  assert.deepEqual(writes, [
    { id: '8', delegate: delegate.id },
    { id: '9', delegate: delegate.id },
  ]);
});

test('a rejected mutation fails the receipt but does not block unrelated work', async () => {
  const issues = [issue(1), issue(2, 'design')];
  const client = fake((query, { id }) => {
    if (query.includes('query Dispatch')) return page(issues);
    if (query.includes('query Check'))
      return { issue: issues.find(i => i.id === id) };
    return { issueUpdate: { success: id === '2', issue: { delegate } } };
  });
  let receipt = '';
  await assert.rejects(
    dispatch(client, true, s => {
      receipt = s;
    }),
    /Unconfirmed/
  );
  assert.match(receipt, /failed[\s\S]*JOV-1[\s\S]*JOV-2/);
});

test('Actions distinguishes a full live lane from a dry run without listing issues', async () => {
  const work = issue(1);
  for (const live of [true, false]) {
    const nodes = live
      ? [work, ...[2, 3, 4].map(n => issue(n, 'agent-ready', { delegate }))]
      : [work];
    let summary = '';
    await dispatch(
      fake(query => {
        assert.match(query, /query Dispatch/);
        return page(nodes);
      }),
      live,
      text => {
        summary = text;
      },
      'actions'
    );
    assert.doesNotMatch(summary, /JOV-|pickup/);
    if (live) {
      assert.match(
        summary,
        /live — success[\s\S]*jovie-web \| 3 \| 3 \| 1 \| 0 \| 0 \| wip-cap/
      );
    } else {
      assert.match(
        summary,
        /dry run — success[\s\S]*jovie-web \| 3 \| 0 \| 1 \| 1 \| 0 \| would-delegate/
      );
    }
  }
});

test('Actions publishes aggregate decisions without issue data or pickup claims', async () => {
  const nodes = [
    issue(1, 'agent-ready', {
      title: 'Private title',
      identifier: 'JOV-123\n::error::private',
    }),
    issue(2, 'design'),
    issue(3, 'infra'),
    issue(4, 'lyb'),
    ...[5, 6, 7].map(n => issue(n, 'lyb', { delegate })),
  ];
  const client = fake((query, { id }) => {
    if (query.includes('query Dispatch')) return page(nodes);
    if (query.includes('query Check'))
      return {
        issue:
          id === '2' ? issue(2, 'needs-human') : nodes.find(i => i.id === id),
      };
    return { issueUpdate: { success: id !== '3', issue: { delegate } } };
  });
  let receipt = '';
  await assert.rejects(
    dispatch(
      client,
      true,
      summary => {
        receipt = summary;
      },
      'actions'
    ),
    /Unconfirmed/
  );
  const notice = actionNotice(receipt);
  assert.match(notice, /^::notice title=Ovie dispatch::## Ovie live — failed/);
  assert.doesNotMatch(notice, /[\r\n]|private|JOV-|::error|delivered/i);
  assert.match(
    notice,
    /jovie-web \| 3 \| 0 \| 1 \| 1 \| 0 \| delegated-pickup-unverified/
  );
  assert.match(notice, /ops-infra \| 3 \| 0 \| 1 \| 0 \| 1 \| unconfirmed/);
  assert.match(
    notice,
    /design-pen \| 3 \| 0 \| 1 \| 0 \| 0 \| recheck-changed/
  );
  assert.match(notice, /lyb-ios \| 3 \| 3 \| 1 \| 0 \| 0 \| wip-cap/);
  assert.match(notice, /summer \| 3 \| 0 \| 0 \| 0 \| 0 \| no-eligible/);
});

test('incomplete labels cannot publish empty lanes as verified results', async () => {
  let receipt = '';
  const partial = issue(1, 'design', {
    labels: { nodes: [], pageInfo: { hasNextPage: true } },
  });
  await assert.rejects(
    dispatch(
      fake(() => page([partial])),
      false,
      summary => {
        receipt = summary;
      },
      'actions'
    ),
    /Incomplete labels/
  );
  assert.match(receipt, /scan failed.*invalid or incomplete response/);
  assert.doesNotMatch(receipt, /no-eligible|jovie-web/);
});

test('workspace label variants route once and full lanes do not borrow seats', async () => {
  const nodes = [
    issue(1, 'ws:ci'),
    issue(2, 'design-system'),
    issue(3, 'remediation:workflow-summer-eve-pin'),
    issue(4, 'needs-human'),
    issue(5, 'area:infra'),
    issue(6, 'ci'),
    issue(7, 'infra'),
    issue(8, 'plan-approved', {
      labels: {
        nodes: [{ name: 'plan-approved' }],
        pageInfo: { hasNextPage: false },
      },
    }),
  ];
  await dispatch(
    fake(() => page(nodes)),
    false,
    summary => {
      assert.match(summary, /ops-infra \| 3 \| 0 \| 4 \| JOV-1, JOV-5, JOV-6 /);
      assert.match(summary, /design-pen \| 3 \| 0 \| 1 \| JOV-2 /);
      assert.match(summary, /summer \| 3 \| 0 \| 1 \| JOV-3 /);
      assert.match(summary, /jovie-web \| 3 \| 0 \| 1 \| JOV-8 /);
    }
  );
});

test('only live successes inside the hour reset the watchdog', () => {
  const run = {
    display_title: 'Ovie dispatch live',
    updated_at: '2026-12-13T20:00:00Z',
  };
  const hour = Date.parse(run.updated_at) + 3600000;
  assert.equal(stale([], hour), true);
  assert.equal(stale([run], hour), true);
  assert.equal(stale([run], hour - 1), false);
  assert.equal(
    stale([{ ...run, display_title: 'Ovie dispatch dry-run' }], hour - 1),
    true
  );
});

test('live dispatch skips delegation when the Capy credit fence is closed', async () => {
  const gate: CreditGate = {
    blockDelegation: true,
    probe: { state: 'exhausted', reason: 'remainingDollars=0' },
  };
  let reported = 0;
  const nodes = [
    issue(8, 'plan-approved', {
      labels: {
        nodes: [{ name: 'plan-approved' }],
        pageInfo: { hasNextPage: false },
      },
    }),
  ];
  let summary = '';
  await dispatch(
    fake(() => page(nodes)),
    true,
    text => {
      summary = text;
    },
    'internal',
    {
      assessCredits: async () => gate,
      reportCreditStall: async () => {
        reported++;
        return { factory: { ok: true, action: 'dry-run' } };
      },
    }
  );
  assert.equal(reported, 1);
  assert.match(summary, /skipped-credits/);
  assert.match(summary, /remainingDollars=0/);
});

test('dry run logs would-skip-credits when cloud credits are exhausted', async () => {
  let summary = '';
  await dispatch(
    fake(() =>
      page([
        issue(8, 'plan-approved', {
          labels: {
            nodes: [{ name: 'plan-approved' }],
            pageInfo: { hasNextPage: false },
          },
        }),
      ])
    ),
    false,
    text => {
      summary = text;
    },
    'internal',
    {
      assessCredits: async () => ({
        blockDelegation: true,
        probe: { state: 'exhausted', reason: 'machine minutes exhausted' },
      }),
      reportCreditStall: async () => ({ factory: { ok: true } }),
    }
  );
  assert.match(summary, /would-skip-credits/);
});

test('Actions dry run warns and reports when the Capy credit balance is unchecked', async t => {
  const warn = t.mock.method(console, 'warn', () => {});
  let summary = '';
  await dispatch(
    fake(() => page([])),
    false,
    text => {
      summary = text;
    },
    'actions',
    {
      assessCredits: async () =>
        creditGateFromProbe({ state: 'unchecked', reason: 'missing_api_key' }),
    }
  );

  assert.match(summary, /Capy cloud credits:.*CAPY_API_KEY is unset/);
  assert.equal(warn.mock.callCount(), 1);
  assert.match(
    String(warn.mock.calls[0]?.arguments[0]),
    /^::warning::.*CAPY_API_KEY is unset/
  );
});

test('forced failure exits nonzero without credentials and repeated incidents reuse the same issue', async () => {
  const result = spawnSync(
    process.execPath,
    ['scripts/ovie-factory/dispatch.mts', 'force-failure'],
    { env: {}, encoding: 'utf8' }
  );
  assert.equal(result.status, 1);
  assert.match(result.stdout, /forced failure/);
  const changes: string[] = [];
  let incident: unknown;
  const client = fake((query, vars) => {
    if (query.includes('query Incident'))
      return {
        issues: {
          nodes: incident
            ? [{ id: incident, state: { type: 'completed' } }]
            : [],
        },
        teams: {
          nodes: [
            {
              id: 'team',
              states: { nodes: [{ id: 'todo', type: 'unstarted' }] },
            },
          ],
        },
      };
    const input = vars.input as { id: string; stateId: string };
    if (!incident) incident = input.id;
    assert.equal(vars.id ?? input.id, incident);
    assert.equal(input.stateId, 'todo');
    changes.push(query.includes('issueCreate') ? 'create' : 'update');
    return { change: { success: true } };
  });
  await alert(client, 'failure');
  await alert(client, 'stale');
  assert.deepEqual(changes, ['create', 'update']);
});

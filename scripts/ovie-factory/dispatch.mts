// api-budget: linear-requests 272/hr - eight ticks with four scan pages and up to fifteen rechecks and mutations each
import { appendFileSync } from 'node:fs';
import { ApiError } from '../../packages/api-client/client.ts';
import {
  createLinearClient,
  type LinearClient,
  LinearGraphQLError,
} from '../../packages/api-client/linear.ts';
import {
  actionRunUrl,
  assessCapyCloudCredits,
  type CreditGate,
  reportCapyCreditStall,
} from './capy-credit-gate.mts';
import caps from './lanes.json' with { type: 'json' };

const capy = 'd8cbf2f3-6b61-4956-be72-744ba96d8e76';
const ready = ['agent-ready', 'plan-approved'];
const active = ['backlog', 'unstarted', 'started', 'triage'];
const fields = `id identifier title description priority createdAt team { key }
  state { type } delegate { id } assignee { name displayName } project { name }
  labels(first: 50) { nodes { name } pageInfo { hasNextPage } }`;
type Lane = keyof typeof caps;
export type Issue = {
  id: string;
  identifier: string;
  title: string;
  description: string | null;
  priority: number;
  createdAt: string;
  team: { key: string };
  state: { type: string };
  delegate: { id: string } | null;
  assignee: { name: string; displayName: string } | null;
  project: { name: string } | null;
  labels: { nodes: { name: string }[]; pageInfo: { hasNextPage: boolean } };
};

export function linear() {
  const key = process.env.LINEAR_API_KEY;
  if (!key) throw new Error('Missing LINEAR_API_KEY');
  return createLinearClient({
    identity: key,
    authorization: () => key,
    legacyStateRoot: null,
  });
}

function labels(issue: Issue) {
  if (issue.labels.pageInfo.hasNextPage) throw new Error('Incomplete labels');
  return issue.labels.nodes.map(l => l.name.toLowerCase());
}

function lane(issue: Issue): Lane | undefined {
  const tags = labels(issue);
  const has = (pattern: RegExp) => tags.some(tag => pattern.test(tag));
  if (!['JOV', 'LYB'].includes(issue.team.key)) return;
  if (
    has(
      /^(?:area:|repo:|product:|lane:)?summer(?:-config)?$|^remediation:.*\bsummer\b/
    )
  )
    return 'summer';
  if (
    has(
      /^(?:area:|lane:)?(?:design|pen|design-pen|design-system|ui|ux)$|^ws:ui-ia$|^remediation:workflow-pen-/
    )
  )
    return 'design-pen';
  if (
    has(
      /^(?:area:|lane:|ws:)?(?:infra|ops|ops-infra|security|ci)$|^repo:(?:ci|symphony-control)$/
    )
  )
    return 'ops-infra';
  if (issue.team.key === 'LYB' || has(/^(?:repo:|product:)?lyb$/))
    return 'lyb-ios';
  return 'jovie-web';
}

function eligible(issue: Issue) {
  const tags = labels(issue);
  const text = [
    ...tags,
    issue.title,
    issue.description,
    issue.assignee?.name,
    issue.assignee?.displayName,
    issue.project?.name,
  ]
    .join('\n')
    .replaceAll('_', '-');
  return (
    issue.state.type === 'unstarted' &&
    issue.delegate === null &&
    tags.some(tag => ready.includes(tag)) &&
    !tags.some(tag =>
      [
        'needs-human-decision',
        'needs-human',
        'tim-action-required',
        'human-review-required',
        'no-auto',
        'tim-hold',
      ].includes(tag)
    ) &&
    !/\b(?:outbound|outreach|money|secrets?|credentials?|passwords?|api[- ]?keys?|access[- ]?tokens?|payments?|payouts?|billing|spend|purchases?|refunds?|pay|charge|invoices?|wire transfer|send (?:an? )?(?:emails?|messages?|dms?))\b/i.test(
      text
    )
  );
}

type Page = {
  issues: {
    nodes: Issue[];
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
  };
};

function scanFailure(error: ApiError) {
  const admission =
    error.kind === 'shed'
      ? [
          'budget-reserve:requests',
          'pace:requests',
          'breaker-probe-in-flight',
          'breaker-open:secondary-rate-limit',
          'breaker-open:probe-failed',
          'breaker-open:transient-failures',
        ].find(reason => error.message === `linear shed: poll shed (${reason})`)
      : undefined;
  return `${error.kind} (${error.status ?? 'no HTTP status'}, ${error.failure ?? admission ?? 'unknown'})`;
}

async function scan(client: LinearClient) {
  const issues = new Map<string, Issue>();
  let after: string | null = null;
  do {
    const { issues: page }: Page = await client.graphql(
      `query Dispatch($after:String,$filter:IssueFilter!) {
      issues(first:50,after:$after,filter:$filter){ nodes { ${fields} } pageInfo {hasNextPage endCursor} }
    }`,
      {
        after,
        filter: {
          team: { key: { in: ['JOV', 'LYB'] } },
          or: [
            { delegate: { id: { eq: capy } }, state: { type: { in: active } } },
            {
              state: { type: { eq: 'unstarted' } },
              labels: { some: { name: { in: ready } } },
            },
          ],
        },
      },
      { priority: 'poll', timeoutMs: 45000 }
    );
    for (const issue of page.nodes) issues.set(issue.id, issue);
    if (!page.pageInfo.hasNextPage) break;
    if (!page.pageInfo.endCursor || page.pageInfo.endCursor === after)
      throw new Error('Invalid Linear cursor');
    after = page.pageInfo.endCursor;
  } while (after);
  return [...issues.values()].sort(
    (a, b) =>
      (a.priority || 5) - (b.priority || 5) ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.identifier.localeCompare(b.identifier)
  );
}

export type DispatchDeps = {
  assessCredits?: typeof assessCapyCloudCredits;
  reportCreditStall?: typeof reportCapyCreditStall;
};

export async function dispatch(
  client: LinearClient,
  live: boolean,
  write: (summary: string) => void,
  audience: 'internal' | 'actions' = 'internal',
  deps: DispatchDeps = {}
) {
  const rows = Object.entries(caps).map(([name, cap]) => ({
    name,
    cap,
    wip: 0,
    ready: 0,
    rechecked: false,
    selected: [] as string[],
    failed: [] as string[],
  }));
  function result(row: (typeof rows)[number], credits: CreditGate | null) {
    if (credits?.blockDelegation)
      return live ? 'skipped-credits' : 'would-skip-credits';
    if (row.failed.length) return 'unconfirmed';
    if (row.selected.length)
      return live ? 'delegated-pickup-unverified' : 'would-delegate';
    if (!row.ready) return 'no-eligible';
    return row.rechecked ? 'recheck-changed' : 'wip-cap';
  }
  const countOrList = (ids: string[]) =>
    audience === 'actions' ? ids.length : ids.join(', ') || '–';
  let complete = false;
  let scanned = false;
  let creditGate: CreditGate | null = null;
  const assess = deps.assessCredits ?? assessCapyCloudCredits;
  const reportStall = deps.reportCreditStall ?? reportCapyCreditStall;
  try {
    creditGate = await assess();
    if (
      creditGate.warn &&
      (live ||
        (audience === 'actions' && creditGate.probe.state === 'unchecked') ||
        process.env.OVIE_DISPATCH_CREDIT_WARN === '1')
    )
      console.warn(`::warning::${creditGate.warn}`);
    if (creditGate.blockDelegation && live) {
      await reportStall({
        probe: creditGate.probe,
        runUrl: actionRunUrl(),
        linear: client,
      });
    } else if (creditGate.probe.state === 'probe_failed') {
      await reportStall({
        probe: creditGate.probe,
        runUrl: actionRunUrl(),
        linear: client,
      });
    }
    const issues = await scan(client);
    for (const row of rows) {
      const group = issues.filter(i => lane(i) === row.name);
      scanned = true;
      row.wip = group.filter(
        i => i.delegate?.id === capy && active.includes(i.state.type)
      ).length;
      const candidates = group.filter(eligible);
      row.ready = candidates.length;
      if (creditGate?.blockDelegation) {
        for (const candidate of candidates) {
          if (row.wip + row.selected.length >= row.cap) break;
          row.selected.push(candidate.identifier);
        }
        continue;
      }
      for (const candidate of candidates) {
        if (row.wip + row.selected.length >= row.cap) break;
        if (live) {
          row.rechecked = true;
          try {
            const { issue } = await client.graphql<{ issue: Issue }>(
              `query Check($id:String!){issue(id:$id){${fields}}}`,
              { id: candidate.id }
            );
            if (lane(issue) !== row.name) continue;
            if (
              issue.delegate?.id === capy &&
              active.includes(issue.state.type)
            )
              row.wip++;
            if (!eligible(issue)) continue;
            const { issueUpdate } = await client.graphql<{
              issueUpdate: {
                success: boolean;
                issue: { delegate: { id: string } | null };
              };
            }>(
              `mutation Delegate($id:String!,$delegate:String!){issueUpdate(id:$id,input:{delegateId:$delegate}){success issue{delegate{id}}}}`,
              { id: issue.id, delegate: capy },
              { maxAttempts: 1 }
            );
            if (!issueUpdate.success || issueUpdate.issue.delegate?.id !== capy)
              throw new Error('Unconfirmed delegation');
          } catch {
            row.failed.push(candidate.identifier);
            break;
          }
        }
        row.selected.push(candidate.identifier);
      }
    }
    if (rows.some(row => row.failed.length))
      throw new Error('Unconfirmed delegations');
    complete = true;
  } catch (error) {
    if (!scanned) {
      const reason =
        error instanceof ApiError
          ? scanFailure(error)
          : error instanceof LinearGraphQLError
            ? 'GraphQL error'
            : 'invalid or incomplete response';
      write(
        `## Ovie ${live ? 'live' : 'dry run'} — scan failed: ${reason}\nLane counts unavailable. No delegations attempted.\n`
      );
    }
    throw error;
  } finally {
    if (scanned)
      write(
        [
          `## Ovie ${live ? 'live' : 'dry run'} — ${complete ? 'success' : 'failed'}`,
          `Lane | Cap | Capy WIP | Eligible | ${live ? 'Delegated' : 'Would delegate'} | Unconfirmed | Result`,
          '---|---|---|---|---|---|---',
          ...rows.map(r =>
            [
              r.name,
              r.cap,
              r.wip,
              r.ready,
              countOrList(r.selected),
              countOrList(r.failed),
              result(r, creditGate),
            ].join(' | ')
          ),
          creditGate?.blockDelegation || creditGate?.probe.state === 'unchecked'
            ? `\nCapy cloud credits: ${creditGate.warn ?? creditGate.probe.reason}\n`
            : '',
        ].join('\n')
      );
  }
}

export function actionNotice(summary: string) {
  const message = summary
    .trim()
    .replaceAll('%', '%25')
    .replaceAll(/\r?\n|\r/g, ' ; ');
  return `::notice title=Ovie dispatch::${message}`;
}

if (import.meta.main) {
  const write = (summary: string) => {
    console.log(actionNotice(summary));
    if (process.env.GITHUB_STEP_SUMMARY)
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  };
  if (process.argv[2] === 'force-failure') {
    write('## Ovie forced failure — no delegation\n');
    process.exitCode = 1;
  } else {
    await dispatch(
      linear(),
      process.argv[2] === 'live',
      write,
      'actions'
    ).catch(() => {
      console.error(
        'Linear dispatch failed. Check access, query and unconfirmed issues.'
      );
      process.exitCode = 1;
    });
  }
}

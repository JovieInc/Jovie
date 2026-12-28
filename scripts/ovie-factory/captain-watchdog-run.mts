// api-budget: capy-api 30/hr - five charter aliases, five roster pages, five message pages, up to fifteen rechecks and sends
// api-budget: linear-requests 40/hr - five charter reads, one inbox inventory, up to fifteen repairs and incident writes
// watcher: hourly GitHub job (captain-watchdog.yml) that replaces the LLM-run captain-watchdog.md runbook (JOV-17542)
//   calls/run=5 charter aliases + <=5 list pages + 5 message pages + 5 charter reads + inbox inventory and repairs; no model calls
//   decisions=captain-watchdog.mts decide(); this file only gathers inputs and carries out the listed actions
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type { LinearClient } from '../../packages/api-client/linear.ts';
import {
  type Captain,
  type Decision,
  decide,
  emptyState,
  type Snapshot,
  type State,
} from './captain-watchdog.mts';
import { linear } from './dispatch.mts';
import { fileOrComment, issueIdFromKey } from './linear-incident.mts';

export const CAPY_API = 'https://api.capy.ai/api/v1';
export const TIM_LINEAR_ID = 'bb142ab2-e0e9-4f89-b330-b484d6b32139';
const CLOSED = ['completed', 'canceled'];
const TIMEOUT_MS = 15_000;
const NO_ACCESS = 'watchdog is off: no Capy access';

export type RosterEntry = {
  name: string;
  thread: string;
  charter: string | null;
  record?: CapyThread;
};
export type CapyThread = {
  id?: string;
  projectId?: string | null;
  authorId?: string | null;
  visibility?: 'org' | 'private';
  personal?: boolean;
  lastActivityAt?: string | null;
  status: 'working' | 'waiting' | 'idle' | 'failed' | 'archived';
  archived: boolean;
  lastModelId: string | null;
  queuedAt: string | null;
  updatedAt: string;
  needsYou?: boolean;
  ask?: { key: string; kind: string; requestKind?: string };
};
type ListedCaptain = CapyThread & { id: string; name: string };
export type Charter = {
  open: number;
  next: string | null;
  movedAt: string | null;
};
export type Capy = {
  thread(id: string): Promise<CapyThread | null>;
  lastAssistantAt(id: string): Promise<string | null>;
  send(id: string, text: string, clientKey: string): Promise<void>;
};
type Fetch = typeof fetch;

export function capyClient(
  key: string,
  fetchImpl: Fetch = fetch,
  base = CAPY_API
): Capy & { roster(hints: RosterEntry[]): Promise<RosterEntry[]> } {
  if (!key.trim()) throw new Error(NO_ACCESS);
  let remaining = 30;
  const call = async (path: string, init: RequestInit = {}) => {
    if (--remaining < 0)
      throw new Error('Capy watchdog request budget exhausted');
    const response = await fetchImpl(`${base}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${key}`,
        'content-type': 'application/json',
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 401 || response.status === 403)
      throw new Error(NO_ACCESS);
    if (response.status === 404 && /^\/threads\/[^/]+$/.test(path)) return null;
    if (response.status === 404) throw new Error(NO_ACCESS);
    if (!response.ok)
      throw new Error(
        `Capy API ${init.method ?? 'GET'} ${path.split('?')[0]}: ${response.status}`
      );
    return response.json();
  };
  return {
    async roster(hints: RosterEntry[]) {
      const known = new Map<string, RosterEntry>();
      let anchor: CapyThread | undefined;
      for (const hint of hints) {
        if (!hint.charter) continue;
        const record: CapyThread | null = await call(
          `/threads/${encodeURIComponent(hint.thread)}`
        );
        if (
          !record?.id ||
          !record.projectId ||
          !record.authorId ||
          record.personal ||
          record.visibility !== 'org'
        )
          continue;
        anchor ??= record;
        known.set(record.id, hint);
      }
      if (!anchor) throw new Error(NO_ACCESS);
      const roster = new Map<string, RosterEntry>();
      let cursor: string | null = null;
      for (let page = 0; page < 5; page++) {
        const params = new URLSearchParams({ limit: '100' });
        if (cursor) params.set('cursor', cursor);
        const result: { items: ListedCaptain[]; cursor: string | null } =
          await call(`/captains?${params}`);
        for (const record of result.items) {
          if (
            record.projectId !== anchor.projectId ||
            record.authorId !== anchor.authorId ||
            record.personal ||
            record.visibility !== 'org' ||
            record.archived ||
            record.status === 'archived'
          )
            continue;
          const hint = known.get(record.id);
          roster.set(record.id, {
            name: hint?.name ?? record.name,
            thread: hint?.thread ?? record.id,
            charter: hint?.charter ?? null,
            record,
          });
        }
        if (result.cursor === null) {
          if (!roster.size) throw new Error(NO_ACCESS);
          return [...roster.values()];
        }
        if (!result.cursor || cursor === result.cursor) break;
        cursor = result.cursor;
      }
      throw new Error('Incomplete Capy captain list');
    },
    thread: id => call(`/threads/${encodeURIComponent(id)}`),
    async lastAssistantAt(id) {
      const page = (await call(
        `/threads/${encodeURIComponent(id)}/messages?limit=50`
      )) as {
        items: { source: string; createdAt?: string }[];
      } | null;
      const times = (page?.items ?? [])
        .filter(m => m.source === 'assistant' && m.createdAt)
        .map(m => m.createdAt as string);
      return times.sort().at(-1) ?? null;
    },
    async send(id, text, clientKey) {
      await call(`/threads/${encodeURIComponent(id)}/message`, {
        method: 'POST',
        body: JSON.stringify({
          text,
          delivery: 'queue',
          clientKey: clientKey.slice(0, 64),
        }),
      });
    },
  };
}

type LinearIssue = {
  identifier: string;
  title: string;
  priority: number;
  state: { type: string };
};

type RelatedIssue = LinearIssue & { comments?: { nodes: { body: string }[] } };

const claimedByOther = (issue: RelatedIssue, captain: string) => {
  const claim = issue.comments?.nodes
    .map(c => /^captain=(\w+)/i.exec(c.body ?? '')?.[1])
    .filter(Boolean)
    .at(-1);
  return Boolean(claim) && claim?.toLowerCase() !== captain.toLowerCase();
};

export async function charterOf(
  client: LinearClient,
  id: string | null,
  charters: Set<string>,
  captain = ''
): Promise<Charter> {
  if (!id) return { open: 0, next: null, movedAt: null };
  const { issue } = await client.graphql<{
    issue: LinearIssue & {
      relations: { nodes: { type: string; relatedIssue: RelatedIssue }[] };
      inverseRelations: { nodes: { type: string; issue: RelatedIssue }[] };
      comments: { nodes: { body: string; createdAt: string }[] };
    };
  }>(
    `query Charter($id:String!){issue(id:$id){identifier title priority state{type}
      relations(first:50){nodes{type relatedIssue{identifier title priority state{type} comments(last:5){nodes{body}}}}}
      inverseRelations(first:50){nodes{type issue{identifier title priority state{type} comments(last:5){nodes{body}}}}}
      comments(last:10){nodes{body createdAt}}}}`,
    { id }
  );
  const movedAt =
    issue.comments.nodes
      .filter(c => !/^Captain watchdog/i.test(c.body ?? ''))
      .map(c => c.createdAt)
      .sort()
      .at(-1) ?? null;
  if (CLOSED.includes(issue.state.type))
    return { open: 0, next: null, movedAt };
  const related = [
    ...issue.relations.nodes
      .filter(r => r.type === 'related')
      .map(r => r.relatedIssue),
    ...issue.inverseRelations.nodes
      .filter(r => r.type === 'related')
      .map(r => r.issue),
  ]
    .filter(
      (r, i, all) =>
        !charters.has(r.identifier) &&
        all.findIndex(o => o.identifier === r.identifier) === i
    )
    .slice(0, 8);
  const rank = (p: number) => p || 5;
  const lanes = related
    .filter(r => !CLOSED.includes(r.state.type))
    .filter(r => !claimedByOther(r, captain))
    .sort((a, b) => rank(a.priority) - rank(b.priority));
  const top = lanes[0] ?? issue;
  return {
    open: Math.max(lanes.length, 1),
    next: `${top.identifier} ${top.title}`.slice(0, 140),
    movedAt,
  };
}

const latest = (values: (string | null)[]) =>
  values.filter(Boolean).sort().at(-1) ?? null;

export function toCaptain(
  entry: RosterEntry,
  t: CapyThread | null,
  said: string | null,
  charter: Charter
): Captain {
  return {
    name: entry.name,
    thread: entry.thread,
    charter: entry.charter,
    status: !t ? 'missing' : t.archived ? 'archived' : t.status,
    model: t?.lastModelId ?? null,
    failure: null,
    updatedAt: t?.updatedAt ?? null,
    openAsks: t && (t.ask || t.needsYou) ? 1 : 0,
    needsYou: t?.needsYou,
    ask: t?.ask?.key
      ? {
          key: issueIdFromKey(`ovie-ask:capy:${entry.thread}:${t.ask.key}`),
          kind: t.ask.requestKind === 'credits' ? 'credits' : t.ask.kind,
        }
      : undefined,
    awaitingCi: 0,
    queued: Boolean(t?.queuedAt),
    lastMovementAt: latest([said, charter.movedAt]),
    openCharterWork: charter.open,
    nextLane: charter.next,
  };
}

export async function gather(
  roster: RosterEntry[],
  capy: Capy,
  client: LinearClient,
  now: string
): Promise<Snapshot> {
  const charters = new Set(
    roster.map(c => c.charter).filter((c): c is string => Boolean(c))
  );
  const captains: Captain[] = [];
  for (const entry of roster) {
    const t = entry.record ?? (await capy.thread(entry.thread));
    const said =
      entry.record && !entry.charter
        ? (entry.record.lastActivityAt ?? null)
        : t
          ? await capy.lastAssistantAt(entry.thread)
          : null;
    captains.push(
      toCaptain(
        entry,
        t,
        said,
        await charterOf(client, entry.charter, charters, entry.name)
      )
    );
  }
  if (captains.every(c => c.status === 'missing')) throw new Error(NO_ACCESS);
  return { now, captains };
}

export async function loadInbox(client: LinearClient, snapshot: Snapshot) {
  const idFor = (thread: string, item: string) =>
    issueIdFromKey(`capy:${thread}:${item}`);
  const current = snapshot.captains.flatMap(c =>
    c.ask ? [idFor(c.thread, c.ask.key)] : []
  );
  const { teams, issues } = await client.graphql<{
    teams: { nodes: { id: string; labels: { nodes: { id: string }[] } }[] };
    issues: {
      nodes: {
        id: string;
        description: string | null;
        state: { type: string };
        labels: { nodes: { id: string }[] };
      }[];
      pageInfo: { hasNextPage: boolean };
    };
  }>(
    `query WatchdogInbox($filter:IssueFilter!) {
      teams(filter:{key:{eq:"JOV"}}){nodes{id labels(filter:{name:{eq:"needs-tim"}}){nodes{id}}}}
      issues(first:100,filter:$filter){nodes{id description state{type} labels(first:2){nodes{id}}} pageInfo{hasNextPage}}
    }`,
    {
      filter: {
        team: { key: { eq: 'JOV' } },
        or: [
          ...(current.length ? [{ id: { in: current } }] : []),
          {
            description: { contains: 'ovie-ask:capy:' },
            labels: { name: { eq: 'needs-tim' } },
            state: { type: { nin: CLOSED } },
          },
        ],
      },
    }
  );
  const team = teams.nodes[0];
  if (!team || team.labels.nodes.length !== 1 || issues.pageInfo.hasNextPage)
    throw new Error('Incomplete Capy inbox inventory');
  const labelId = team.labels.nodes[0].id;
  const closable = new Set<string>();
  for (const row of issues.nodes) {
    const match = /<!-- ovie-ask:capy:([\w-]+):([a-f0-9-]{36}) -->$/u.exec(
      row.description?.trim() ?? ''
    );
    if (!match || idFor(match[1], match[2]) !== row.id) {
      if (current.includes(row.id))
        throw new Error('Capy question marker mismatch');
      continue;
    }
    const captain = snapshot.captains.find(c => c.thread === match[1]);
    if (!captain) continue;
    const open =
      !CLOSED.includes(row.state.type) &&
      row.labels.nodes.length === 1 &&
      row.labels.nodes[0].id === labelId;
    if (open) closable.add(row.id);
    if (open || current.includes(row.id)) (captain.inbox ??= []).push(match[2]);
  }
  return async (thread: string, item: string, open: boolean) => {
    const id = idFor(thread, item);
    if (!open) {
      if (!closable.has(id)) throw new Error('Unverified Capy question');
      const { issueRemoveLabel } = await client.graphql<{
        issueRemoveLabel: { success: boolean };
      }>(
        `mutation CloseWatchdogAsk($id:String!, $labelId:String!){
          issueRemoveLabel(id:$id,labelId:$labelId){success}
        }`,
        { id, labelId },
        { maxAttempts: 1 }
      );
      if (!issueRemoveLabel.success)
        throw new Error('Capy question close rejected');
      return;
    }
    const { issueCreate } = await client.graphql<{
      issueCreate: { success: boolean };
    }>(
      `mutation OpenWatchdogAsk($input:IssueCreateInput!){issueCreate(input:$input){success}}`,
      {
        input: {
          id,
          teamId: team.id,
          labelIds: [labelId],
          assigneeId: TIM_LINEAR_ID,
          title: `Review the open Capy question in ${thread} (${item.slice(0, 8)})`,
          description: `Answer the original question in Capy. This reminder grants no access or approval.\n\n<!-- ovie-ask:capy:${thread}:${item} -->`,
        },
      },
      { maxAttempts: 1 }
    );
    if (!issueCreate.success) throw new Error('Capy question open rejected');
  };
}

export type Effects = {
  inbox?(thread: string, item: string, open: boolean): Promise<void>;
  send(thread: string, text: string, clientKey: string): Promise<void>;
  status(thread: string): Promise<string>;
  incident(title: string, body: string): Promise<string>;
  comment(issue: string, body: string): Promise<void>;
};

export async function act(
  decisions: Decision[],
  extras: {
    now: string;
    breakerTripped: boolean;
    rollup: string | null;
    models: Record<string, string | null>;
  },
  effects: Effects
): Promise<string[]> {
  const done: string[] = [];
  for (const d of decisions) {
    if (d.action === 'open_inbox' || d.action === 'close_inbox') {
      if (!effects.inbox || !d.item)
        throw new Error('Incomplete Capy inbox action');
      await effects.inbox(d.thread, d.item, d.action === 'open_inbox');
      done.push(`${d.thread}: ${d.action}`);
      continue;
    }
    if ((d.action === 'retry' || d.action === 'steer') && d.message) {
      const want = d.action === 'retry' ? 'failed' : 'idle';
      const status = await effects.status(d.thread);
      if (status !== want) {
        done.push(
          `${d.thread}: ${d.action} skipped, status changed to ${status}`
        );
        continue;
      }
      await effects.send(
        d.thread,
        d.message,
        `watchdog-${d.thread}-${extras.now}`
      );
      done.push(`${d.thread}: ${d.action} sent`);
    } else if (d.action === 'alert') {
      const id = await effects.incident(
        `Captain watchdog: ${d.captain} (${d.thread}) not recovering`,
        `${d.reason}\n\nThread: ${d.thread}\nCharter: ${d.charter ?? 'none'}\nModel: ${extras.models[d.thread] ?? 'unknown'}\nKind: ${d.kind}\n\nFiled by the captain watchdog job (JOV-17542, JOV-17329).`
      );
      done.push(`${d.thread}: alert on ${id}`);
    }
  }
  if (extras.breakerTripped) {
    const id = await effects.incident(
      'Captain watchdog: retry breaker tripped',
      `Three or more captain stalls in 30 minutes at ${extras.now}; every retry is held until the rate drops. JOV-17329.`
    );
    done.push(`breaker: alert on ${id}`);
  }
  if (extras.rollup) {
    await effects.comment('JOV-17329', extras.rollup);
    done.push('rollup posted on JOV-17329');
  }
  return done;
}

type LogRow = {
  at: string;
  captain: string;
  thread: string;
  outcome: string;
  action: string;
  try?: number;
};

export function rollupText(rows: LogRow[], day: string): string | null {
  const la = (iso: string) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
    }).format(new Date(iso));
  const today = rows.filter(r => la(r.at) === day);
  if (!today.length) return null;
  const by = new Map<string, Record<string, number>>();
  for (const r of today) {
    const key = `${r.captain} (${r.thread})`;
    const counts = by.get(key) ?? {
      ok: 0,
      stalled: 0,
      fixed: 0,
      steered: 0,
      alerted: 0,
    };
    counts[r.outcome] = (counts[r.outcome] ?? 0) + 1;
    by.set(key, counts);
  }
  const lines = [...by].map(
    ([k, c]) =>
      `- ${k}: ok ${c.ok}, stalled ${c.stalled}, fixed ${c.fixed}, steered ${c.steered}, alerted ${c.alerted}, waiting on Tim ${c.waiting_on_tim ?? 0}, out of credits ${c.out_of_credits ?? 0}`
  );
  return `Captain watchdog daily roll-up for ${day} (America/Los_Angeles), ${new Set(today.map(r => r.at)).size} run(s):\n\n${lines.join('\n')}`;
}

export const RUN_INTERVAL_MS = 55 * 60_000;

export function due(lastRunAt: string | null, now: string, force = false) {
  return (
    force ||
    !lastRunAt ||
    Date.parse(now) - Date.parse(lastRunAt) >= RUN_INTERVAL_MS
  );
}

function previousDay(iso: string) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
  }).format(new Date(Date.parse(iso) - 24 * 3600_000));
}

async function main() {
  const capy = capyClient(process.env.CAPY_API_KEY ?? '');
  const dir =
    process.env.CAPTAIN_WATCHDOG_DIR ??
    join(process.cwd(), '.captain-watchdog');
  mkdirSync(dir, { recursive: true });
  const lastRunPath = join(dir, 'last-run');
  const startedAt = new Date().toISOString();
  if (
    !due(
      existsSync(lastRunPath) ? readFileSync(lastRunPath, 'utf8').trim() : null,
      startedAt,
      Boolean(process.env.CAPTAIN_WATCHDOG_FORCE)
    )
  ) {
    console.log('Captain watchdog: last run under an hour ago; not due.');
    return;
  }
  const statePath = join(dir, 'state.json');
  const logPath = join(dir, 'log.jsonl');
  const hints: RosterEntry[] = JSON.parse(
    readFileSync(new URL('./captain-watchdog.json', import.meta.url), 'utf8')
  ).captains;
  const client = linear();
  const previous: State = existsSync(statePath)
    ? JSON.parse(readFileSync(statePath, 'utf8'))
    : emptyState();
  const snapshot = await gather(
    await capy.roster(hints),
    capy,
    client,
    startedAt
  );
  const inbox = await loadInbox(client, snapshot);
  const result = decide(snapshot, previous);
  const pending = structuredClone(result.state);
  for (const d of result.decisions) {
    if (d.kind === 'out_of_credits' && d.action === 'alert')
      pending.captains[d.thread].alerted = false;
  }
  writeFileSync(statePath, `${JSON.stringify(pending, null, 2)}\n`);
  for (const d of result.decisions)
    appendFileSync(
      logPath,
      `${JSON.stringify({ at: snapshot.now, ...d, try: result.state.captains[d.thread]?.tries ?? 0, run: result.state.captains[d.thread]?.runs ?? 0 })}\n`
    );
  const rows: LogRow[] = existsSync(logPath)
    ? readFileSync(logPath, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map(l => JSON.parse(l))
    : [];
  const models = Object.fromEntries(
    snapshot.captains.map(c => [c.thread, c.model])
  );
  const done = await act(
    result.decisions,
    {
      now: snapshot.now,
      breakerTripped: result.breakerTripped,
      rollup: result.rollup
        ? rollupText(rows, previousDay(snapshot.now))
        : null,
      models,
    },
    {
      async inbox(thread, item, open) {
        const current = await capy.thread(thread);
        if (
          !current ||
          current.archived ||
          current.personal ||
          current.visibility !== 'org'
        )
          throw new Error('Cannot verify Capy question');
        if (
          open
            ? !current.ask?.key ||
              issueIdFromKey(`ovie-ask:capy:${thread}:${current.ask.key}`) !==
                item
            : current.ask ||
              current.needsYou !== false ||
              current.status === 'waiting'
        )
          throw new Error('Capy question changed during reconciliation');
        await inbox(thread, item, open);
      },
      send: (thread, text, clientKey) => capy.send(thread, text, clientKey),
      status: async thread => (await capy.thread(thread))?.status ?? 'missing',
      incident: async (title, body) =>
        (
          await fileOrComment(client, {
            title,
            body,
            priority: 2,
            relatedTo: 'JOV-17329',
            assigneeId: TIM_LINEAR_ID,
          })
        ).identifier,
      async comment(issue, body) {
        const { issue: found } = await client.graphql<{
          issue: { id: string };
        }>('query One($id:String!){issue(id:$id){id}}', { id: issue });
        await client.graphql(
          'mutation C($input:CommentCreateInput!){commentCreate(input:$input){success}}',
          { input: { issueId: found.id, body } },
          { maxAttempts: 1 }
        );
      },
    }
  );
  writeFileSync(statePath, `${JSON.stringify(result.state, null, 2)}\n`);
  writeFileSync(lastRunPath, `${startedAt}\n`);
  for (const d of result.decisions) console.log(d.line);
  for (const line of done) console.log(line);
}

if (import.meta.main)
  await main().catch(error => {
    console.error(
      `Captain watchdog failed: ${error instanceof Error ? error.message : 'unknown error'}`
    );
    process.exitCode = 1;
  });

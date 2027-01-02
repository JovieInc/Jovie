// api-budget: capy-api 30/hr - ten thread reads, ten message-page reads and at most ten sends per hourly run
// api-budget: linear-requests 40/hr - ten charter reads per hourly run plus at most a few incident writes
// watcher: hourly GitHub job (captain-watchdog.yml) that replaces the LLM-run captain-watchdog.md runbook (JOV-17542)
//   calls/run=10 thread reads + 10 message-page reads + 5 charter reads + <=10 sends; no model calls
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
  buildFactoryFailure,
  emitFactoryFailure,
} from '../lib/factory-failure-event.mjs';
import {
  type Captain,
  type Decision,
  decide,
  emptyState,
  type Snapshot,
  type State,
} from './captain-watchdog.mts';
import { linear } from './dispatch.mts';
import { fileOrComment } from './linear-incident.mts';

export const CAPY_API = 'https://api.capy.ai/api/v1';
export const TIM_LINEAR_ID = 'bb142ab2-e0e9-4f89-b330-b484d6b32139';
const CLOSED = ['completed', 'canceled'];
const TIMEOUT_MS = 15_000;

export type RosterEntry = {
  name: string;
  thread: string;
  charter: string | null;
};
export type CapyThread = {
  status: 'working' | 'waiting' | 'idle' | 'failed' | 'archived';
  archived: boolean;
  lastModelId: string | null;
  queuedAt: string | null;
  updatedAt: string;
  needsYou?: boolean;
  ask?: {
    key?: string;
    kind?: string;
    requestKind?: string;
    text?: string;
    message?: string;
    title?: string;
  };
  device?: { name?: string };
};
export type Charter = {
  open: number;
  next: string | null;
  movedAt: string | null;
};
export type Capy = {
  thread(id: string): Promise<CapyThread | null>;
  lastAssistantAt(id: string): Promise<string | null>;
  lastAskText(id: string): Promise<string | null>;
  send(id: string, text: string, clientKey: string): Promise<void>;
};

export function askTextFromThread(t: Pick<CapyThread, 'ask'> | null): string {
  if (!t?.ask || typeof t.ask !== 'object') return '';
  const ask = t.ask;
  return [
    ...new Set(
      [ask.text, ask.message, ask.title]
        .map(value => (typeof value === 'string' ? value.trim() : ''))
        .filter(Boolean)
    ),
  ].join('\n');
}

export function askTextFromMessages(
  items: { source?: string; text?: string; content?: string }[]
): string {
  for (const item of items) {
    if (item.source !== 'assistant') continue;
    const body = (item.text ?? item.content ?? '').trim();
    if (!body) continue;
    if (
      /needs you|provide a working test environment|add credits|pick a plan|waiting_for_user|input_required|blocked/i.test(
        body
      )
    )
      return body;
  }
  return '';
}
type Fetch = typeof fetch;

export function capyClient(
  key: string,
  fetchImpl: Fetch = fetch,
  base = CAPY_API
): Capy {
  const call = async (path: string, init: RequestInit = {}) => {
    const response = await fetchImpl(`${base}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${key}`,
        'content-type': 'application/json',
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 404) return null;
    if (!response.ok)
      throw new Error(
        `Capy API ${init.method ?? 'GET'} ${path.split('?')[0]}: ${response.status}`
      );
    return response.json();
  };
  return {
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
    async lastAskText(id) {
      const page = (await call(
        `/threads/${encodeURIComponent(id)}/messages?limit=30`
      )) as {
        items: { source?: string; text?: string; content?: string }[];
      } | null;
      return askTextFromMessages(page?.items ?? []) || null;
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
  charter: Charter,
  askText: string | null = null
): Captain {
  const inlineAsk = askTextFromThread(t);
  const resolvedAsk = inlineAsk || (askText?.trim() ?? '');
  const askKind =
    t?.ask?.requestKind === 'credits' || t?.ask?.kind === 'credits'
      ? 'credits'
      : (t?.ask?.kind ?? t?.ask?.requestKind ?? '');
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
    ask:
      t?.ask?.key && askKind
        ? { key: t.ask.key, kind: askKind }
        : t?.ask?.key
          ? { key: t.ask.key, kind: askKind || 'conversation' }
          : undefined,
    askText: resolvedAsk || undefined,
    awaitingCi: 0,
    queued: Boolean(t?.queuedAt),
    lastMovementAt: latest([said, charter.movedAt]),
    openCharterWork: charter.open,
    nextLane: charter.next,
  };
}

type WatchdogConfig = {
  captains: RosterEntry[];
  factoryThreads?: RosterEntry[];
};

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
    const t = await capy.thread(entry.thread);
    const needsAskText = t && (t.needsYou || t.ask || t.status === 'waiting');
    const [said, askText] = await Promise.all([
      t ? capy.lastAssistantAt(entry.thread) : null,
      needsAskText ? capy.lastAskText(entry.thread) : null,
    ]);
    captains.push(
      toCaptain(
        entry,
        t,
        said,
        await charterOf(client, entry.charter, charters, entry.name),
        askText
      )
    );
  }
  return { now, captains };
}

export function mergeRoster(config: WatchdogConfig): RosterEntry[] {
  const seen = new Set<string>();
  const merged: RosterEntry[] = [];
  for (const entry of [...config.captains, ...(config.factoryThreads ?? [])]) {
    if (seen.has(entry.thread)) continue;
    seen.add(entry.thread);
    merged.push(entry);
  }
  return merged;
}

export type Effects = {
  send(thread: string, text: string, clientKey: string): Promise<void>;
  status(thread: string): Promise<string>;
  incident(title: string, body: string): Promise<string>;
  comment(issue: string, body: string): Promise<void>;
  factoryFailure?(decision: Decision): Promise<{
    ok: boolean;
    action?: string;
    id?: string | null;
    reason?: string;
  }>;
};

export async function act(
  decisions: Decision[],
  extras: {
    now: string;
    breakerTripped: boolean;
    rollup: string | null;
    models: Record<string, string | null>;
  },
  effects: Effects,
  state?: State
): Promise<string[]> {
  const done: string[] = [];
  for (const d of decisions) {
    if ((d.action === 'retry' || d.action === 'steer') && d.message) {
      const status = await effects.status(d.thread);
      const allowed =
        d.action === 'retry'
          ? status === 'failed'
          : d.kind === 'blue_routine'
            ? ['idle', 'waiting', 'working'].includes(status)
            : status === 'idle';
      if (!allowed) {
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
    } else if (d.action === 'factory_failure') {
      const entry = state?.captains[d.thread];
      if (!effects.factoryFailure || !d.factoryFailure || !entry)
        throw new Error('Incomplete factory failure action');
      const result = await effects.factoryFailure(d).catch(() => null);
      if (
        !result?.ok ||
        !result.id ||
        !['created', 'updated', 'commented', 'unchanged'].includes(
          result.action ?? ''
        )
      ) {
        done.push(
          `${d.thread}: factory_failure not delivered (${result?.reason ?? result?.action ?? 'delivery error'}); will retry`
        );
        continue;
      }
      entry.alerted = true;
      d.outcome = 'alerted';
      d.line = `${d.captain} (${d.thread}): alerted — ${d.reason}`;
      done.push(`${d.thread}: factory_failure emitted`);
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
      `- ${k}: ok ${c.ok}, stalled ${c.stalled}, fixed ${c.fixed}, steered ${c.steered}, alerted ${c.alerted}`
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
  const key = process.env.CAPY_API_KEY?.trim();
  if (!key) {
    console.log(
      'Captain watchdog: CAPY_API_KEY is not set; exiting without changes.'
    );
    return;
  }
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
  const config: WatchdogConfig = JSON.parse(
    readFileSync(new URL('./captain-watchdog.json', import.meta.url), 'utf8')
  );
  const roster = mergeRoster(config);
  const capy = capyClient(key);
  const client = linear();
  const previous: State = existsSync(statePath)
    ? JSON.parse(readFileSync(statePath, 'utf8'))
    : emptyState();
  const snapshot = await gather(roster, capy, client, startedAt);
  const result = decide(snapshot, previous);
  writeFileSync(statePath, `${JSON.stringify(result.state, null, 2)}\n`);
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
      factoryFailure: async d => {
        if (!d.factoryFailure) throw new Error('Missing factory failure event');
        const runUrl =
          process.env.GITHUB_SERVER_URL &&
          process.env.GITHUB_REPOSITORY &&
          process.env.GITHUB_RUN_ID
            ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
            : 'https://github.com/JovieInc/Jovie/actions/workflows/captain-watchdog.yml';
        const event = buildFactoryFailure({
          source: `captain-watchdog:blue-note:${d.thread}`,
          severity: d.factoryFailure.severity,
          owner: d.factoryFailure.needsTim ? 'tim' : 'jovie-ci',
          link: runUrl,
          fingerprint: d.factoryFailure.fingerprint,
          needsTim: d.factoryFailure.needsTim,
          detail: `${d.reason}\n\n${d.factoryFailure.detail}\n\nThread: ${d.thread}\nCaptain: ${d.captain}`,
        });
        return emitFactoryFailure(event, {
          env: process.env,
        });
      },
    },
    result.state
  ).finally(() => {
    writeFileSync(statePath, `${JSON.stringify(result.state, null, 2)}\n`);
    for (const d of result.decisions)
      appendFileSync(
        logPath,
        `${JSON.stringify({ at: snapshot.now, ...d, try: result.state.captains[d.thread]?.tries ?? 0, run: result.state.captains[d.thread]?.runs ?? 0 })}\n`
      );
  });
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

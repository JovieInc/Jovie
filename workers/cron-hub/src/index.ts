// api-budget: github-user-core 8/hr - one dispatch and one independent watchdog every fifteen minutes
import {
  createGitHubClient,
  GITHUB_API,
} from '../../../packages/api-client/github.ts';
import { MemoryLedgerStore } from '../../../packages/api-client/store.ts';
/**
 * jovie-cron-hub: the one Cloudflare cron. Dispatches registered tasks
 * (src/tasks.ts) and exposes per-task freshness for the dead-man. Event-driven
 * checks never live here; this is only for jobs with no event to trigger them.
 */
import {
  afterRun,
  dueTasks,
  EMPTY_STATE,
  overdue,
  type Task,
  type TaskState,
} from './schedule.ts';
import { TASKS } from './tasks.ts';

const ledger = new MemoryLedgerStore();

type KV = {
  get(k: string): Promise<string | null>;
  put(k: string, v: string): Promise<void>;
};
type Env = { STATE: KV; [secret: string]: unknown };

async function loadStates(env: Env, tasks: readonly Task[]) {
  const entries = await Promise.all(
    tasks.map(async t => {
      const raw = await env.STATE.get(`task:${t.id}`);
      return [
        t.id,
        raw ? (JSON.parse(raw) as TaskState) : EMPTY_STATE,
      ] as const;
    })
  );
  return Object.fromEntries(entries);
}

export async function dispatch(
  task: Task,
  env: Env,
  fetchImpl: typeof fetch = fetch
): Promise<boolean> {
  const secret = env[task.secret];
  if (typeof secret !== 'string' || !secret) return false;
  try {
    if (task.secret === 'OVIE_ACTIONS_TOKEN') {
      if (task.id !== 'ovie-dispatch' && task.id !== 'ovie-watch') return false;
      const path = `/repos/JovieInc/Jovie/actions/workflows/${task.id}.yml/dispatches`;
      if (task.url !== `${GITHUB_API}${path}`) return false;
      const github = createGitHubClient({
        token: secret,
        fetch: fetchImpl,
        store: ledger,
      });
      const response = await github.rest(
        'POST',
        path,
        task.id === 'ovie-dispatch'
          ? { ref: 'main', inputs: { mode: 'live' } }
          : { ref: 'main' },
        {
          headers: { 'user-agent': 'jovie-cron-hub/1' },
          maxAttempts: 1,
          timeoutMs: 10000,
          maxWaitMs: 5000,
        }
      );
      return response.status >= 200 && response.status < 300;
    }
    const res = await fetchImpl(task.url, {
      method: 'POST',
      headers: { authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(25_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function tick(
  env: Env,
  now = Date.now(),
  fetchImpl: typeof fetch = fetch,
  tasks: readonly Task[] = TASKS
) {
  const states = await loadStates(env, tasks);
  const due = dueTasks(tasks, states, now);
  const results = await Promise.all(
    due.map(async task => {
      const ok = await dispatch(task, env, fetchImpl);
      const next = afterRun(states[task.id] ?? EMPTY_STATE, ok, now);
      await env.STATE.put(`task:${task.id}`, JSON.stringify(next));
      return { id: task.id, ok };
    })
  );
  await env.STATE.put('hub:lastTickAt', String(now));
  const failed = results.filter(r => !r.ok).map(r => r.id);
  if (failed.length) console.error(JSON.stringify({ hub: 'cron-hub', failed }));
  return { dispatched: results.length, failed };
}

export default {
  async scheduled(event: { scheduledTime: number }, env: Env) {
    const result = await tick(env, event.scheduledTime);
    if (result.failed.length)
      throw new Error(`Failed tasks: ${result.failed.join(', ')}`);
  },
  async fetch(_req: Request, env: Env) {
    const states = await loadStates(env, TASKS);
    const last = await env.STATE.get('hub:lastTickAt');
    return new Response(
      JSON.stringify({
        last_cron_at: last ? new Date(Number(last)).toISOString() : null,
        overdue: overdue(TASKS, states, Date.now()),
        tasks: TASKS.map(t => ({
          id: t.id,
          everyMin: t.everyMin,
          enabled: t.enabled,
          ...states[t.id],
        })),
      }),
      { headers: { 'content-type': 'application/json' } }
    );
  },
};

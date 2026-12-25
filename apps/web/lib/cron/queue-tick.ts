import 'server-only';

import { captureError } from '@/lib/error-tracking';
import { redactSensitiveString } from '@/lib/sentry/redact-sensitive';
import {
  extractErrorMessage,
  unwrapFailedQueryError,
} from '@/lib/utils/errors';

/**
 * One tick for the queue-polling crons. Compounding (Tim 2026-10-31): N jobs
 * polling on the same schedule become one job running N tasks. Most handlers
 * fan out to the existing cron route's GET, unchanged, so auth, limits and
 * behavior stay with the route. `workflows` and `merch-generation-recovery`
 * run their lib function directly: the workflow route also requires a jov.ie
 * host, and Vercel cron requests arrive on the deployment host. Enqueue sites
 * kick a single queue through `kickQueue` (event-driven); the 30-minute cron
 * is the fail-safe.
 */
export const QUEUE_HANDLERS = [
  {
    name: 'interviews',
    load: () => import('@/app/api/cron/summarize-interviews/route'),
  },
  {
    name: 'ingestion',
    load: () => import('@/app/api/cron/process-ingestion-jobs/route'),
  },
  {
    name: 'workflows',
    load: () =>
      import('@/lib/connectors/workflows/process-workflow-runs').then(
        module => ({ GET: () => module.processWorkflowRuns() })
      ),
  },
  {
    name: 'merch',
    load: () => import('@/app/api/cron/process-merch-fulfillment/route'),
  },
  {
    name: 'merch-generation-recovery',
    run: () =>
      import('@/lib/merch/generation-recovery').then(module =>
        module.reconcileMerchGeneration()
      ),
  },
] as const;

export type QueueName = (typeof QUEUE_HANDLERS)[number]['name'];

export function selectQueues(only: string | null): readonly QueueName[] {
  const all = QUEUE_HANDLERS.map(h => h.name);
  if (!only) return all;
  const wanted = new Set(only.split(',').map(s => s.trim()));
  return all.filter(name => wanted.has(name));
}

export interface QueueResult {
  name: QueueName;
  ok: boolean;
  status: number;
  durationMs: number;
}

/** Driver message only: a failed query's own message carries its bound params. */
function safeFailureReason(error: unknown): string {
  const message = extractErrorMessage(unwrapFailedQueryError(error).error);
  return redactSensitiveString(message.split('\nparams:')[0]).slice(0, 500);
}

async function responseFailureReason(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => null);
  return body && typeof body === 'object' && 'error' in body
    ? safeFailureReason(body.error)
    : 'no error in response';
}

/** The production logger is a no-op, so Sentry is the record of a failed queue. */
async function reportQueueFailure(
  queue: QueueName,
  status: number,
  reason: string
): Promise<void> {
  await captureError(
    `Queue tick: ${queue} failed`,
    new Error(`${queue} queue failed with ${status}: ${reason}`),
    {
      route: '/api/cron/queue-tick',
      queue,
      status,
      fingerprint: `queue-tick:${queue}`,
    }
  );
}

async function runQueue(
  handler: (typeof QUEUE_HANDLERS)[number],
  request: Request
): Promise<{ status: number; failure?: string }> {
  try {
    if ('run' in handler) {
      await handler.run();
      return { status: 200 };
    }
    const route = await handler.load();
    const response = await route.GET(request);
    return response.ok
      ? { status: response.status }
      : {
          status: response.status,
          failure: await responseFailureReason(response),
        };
  } catch (error) {
    // A handler that threw is a failed queue, never a skipped one.
    return { status: 500, failure: safeFailureReason(error) };
  }
}

export async function runQueueTick(
  request: Request,
  only: string | null,
  now: () => number = Date.now
): Promise<QueueResult[]> {
  const names = new Set(selectQueues(only));
  return Promise.all(
    QUEUE_HANDLERS.filter(h => names.has(h.name)).map(async handler => {
      const startedAt = now();
      const { status, failure } = await runQueue(handler, request);
      const durationMs = now() - startedAt;
      if (failure !== undefined) {
        await reportQueueFailure(handler.name, status, failure);
      }
      return {
        name: handler.name,
        ok: failure === undefined,
        status,
        durationMs,
      };
    })
  );
}

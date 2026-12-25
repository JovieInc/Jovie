import 'server-only';
import { start } from 'workflow/api';
import type { KitShotRequest } from '@/lib/kits/generate';
import { kitShotWorkflow } from '@/workflows/kit-shot';

/**
 * Queues one kit shot as a durable workflow run. Callers (the retargeting
 * package, the library) start it on a person's action; nothing polls.
 */
export async function startKitShotJob(
  request: KitShotRequest
): Promise<{ readonly runId: string }> {
  const run = await start(kitShotWorkflow, [request]);
  return { runId: run.runId };
}

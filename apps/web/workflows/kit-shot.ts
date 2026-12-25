import { FatalError } from 'workflow';
import type { KitShotOutcome, KitShotRequest } from '@/lib/kits/generate';

/**
 * One kit shot. Generation, the kit check and retries all run in one step so
 * a crash never re-bills a finished attempt; the step does not auto-retry.
 * An unexpected error alerts and ends the run.
 */
export async function runKitShot(
  request: KitShotRequest
): Promise<KitShotOutcome> {
  'use step';

  const [{ generateKitShot }, { defaultKitShotDeps }] = await Promise.all([
    import('@/lib/kits/generate'),
    import('@/lib/kits/runtime'),
  ]);
  try {
    return await generateKitShot(request, defaultKitShotDeps());
  } catch (error) {
    const { captureError } = await import('@/lib/error-tracking');
    await captureError('Kit shot job crashed', error, {
      route: 'workflow:kit-shot',
      jobId: request.jobId,
      kitId: request.kit.id,
    });
    throw new FatalError(
      `kit shot ${request.jobId} crashed: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

export async function kitShotWorkflow(
  request: KitShotRequest
): Promise<KitShotOutcome> {
  'use workflow';

  return runKitShot(request);
}

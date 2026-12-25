import 'server-only';

import { cleanupExpiredTeleprompterUploadIntents } from '@/lib/teleprompter/takes/upload-intents';
import { runStoredSizeChecks } from './stored-size-check';

type Counts = Record<string, number>;

/** Each cleanup deletes files one by one inside the cron's 60-second budget. */
const TAKE_CLEANUP_LIMIT = 50;

/**
 * Production builds strip `console` calls, so this writes to stdout directly.
 * Counts only: a pathname names the account that uploaded it.
 */
function logRun(job: string, outcome: Counts | 'failed'): void {
  process.stdout.write(`upload-cleanup: ${job} ${JSON.stringify(outcome)}\n`);
}

async function logged(
  job: string,
  run: () => Promise<Counts>
): Promise<Counts> {
  try {
    const counts = await run();
    logRun(job, counts);
    return counts;
  } catch (error) {
    logRun(job, 'failed');
    throw error;
  }
}

/** Removes oversized account videos and take uploads that were never saved. */
export async function uploadCleanupCronJobs<T>(
  run: (name: string, job: () => Promise<Counts>) => Promise<T>
): Promise<{ storedSizeChecks: T; teleprompterUploadIntents: T }> {
  return {
    storedSizeChecks: await run('storedSizeChecks', () =>
      logged('storedSizeChecks', () => runStoredSizeChecks())
    ),
    teleprompterUploadIntents: await run(
      'teleprompterUploadIntents',
      async () => {
        const counts = await logged('teleprompterUploadIntents', () =>
          cleanupExpiredTeleprompterUploadIntents({ limit: TAKE_CLEANUP_LIMIT })
        );
        if (counts.failed > 0) {
          throw new Error(`${counts.failed} take upload cleanups failed`);
        }
        return counts;
      }
    ),
  };
}

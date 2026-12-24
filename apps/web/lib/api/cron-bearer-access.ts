import type { AccessPolicy } from '@/lib/api/route-pipeline';
import { verifyCronRequest } from '@/lib/cron/auth';

/** Machine callers that hold the cron secret (agents, CI). Nobody else. */
export function cronBearerAccess(route: string): AccessPolicy<null> {
  return {
    name: 'cron-bearer',
    async authorize(request) {
      const failure = verifyCronRequest(request, { route });
      return failure
        ? { ok: false, status: failure.status, body: { error: 'unauthorized' } }
        : { ok: true, auth: null };
    },
  };
}

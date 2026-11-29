import type { AccessPolicy } from '@/lib/api/route-pipeline';
import { verifyCronRequest } from '@/lib/cron/auth';

/**
 * Who may create or release a test-account lease: the same machine callers
 * that hold the cron secret (agents' prodcert walks, CI). Nobody else.
 */
export function testAccountLeaseAccess(route: string): AccessPolicy<null> {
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

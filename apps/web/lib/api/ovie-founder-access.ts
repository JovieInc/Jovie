import 'server-only';

import { authorizeSummerControl } from '@/lib/ovie/control';
import { resolveOviePrincipal } from '@/lib/ovie/mcp/principal';
import type { OvieMcpPrincipal } from '@/lib/ovie/mcp/types';
import type { AccessPolicy } from './route-pipeline';

/**
 * The founder gate Ovie's own routes use: an Ovie OAuth bearer (a Mac agent)
 * or a signed-in admin session. 401 unauthenticated, 403 not an admin, 503
 * when the principal can't be resolved.
 */
export function ovieFounderAccess(): AccessPolicy<OvieMcpPrincipal> {
  return {
    name: 'ovie-founder',
    async authorize(request) {
      let principal: OvieMcpPrincipal;
      try {
        principal = await resolveOviePrincipal(request);
      } catch {
        return { ok: false, status: 503, body: { error: 'unavailable' } };
      }
      const gate = authorizeSummerControl(principal);
      if (!gate.ok) {
        return {
          ok: false,
          status: gate.status,
          body: { error: gate.status === 401 ? 'unauthorized' : 'forbidden' },
        };
      }
      return { ok: true, auth: principal };
    },
  };
}

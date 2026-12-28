import 'server-only';
import type { AccessPolicy } from '@/lib/api/route-pipeline';
import { getAppUserEntitlements } from '@/lib/entitlements/server';
import { decideEntitlement } from '@/lib/entitlements/verdict';
import { resolveMobileReadyProfile } from './ready-profile-route';

export const mobileTaskAccess: AccessPolicy<{
  actorId: string;
  profileId: string;
}> = {
  name: 'mobile-tasks',
  async authorize(request) {
    const authorization = request.headers.get('authorization');
    if (!authorization || !/^Bearer \S+$/iu.test(authorization))
      return { ok: false, status: 401, body: { error: 'Unauthorized' } };
    const resolved = await resolveMobileReadyProfile(
      new Request(request.url, { headers: { authorization } })
    );
    if (!resolved.ok)
      return {
        ok: false,
        status: resolved.response.status,
        body: await resolved.response.json(),
      };
    const { clerkUserId: actorId, profile } = resolved.context;
    const verdict = decideEntitlement(
      await getAppUserEntitlements(actorId),
      'canAccessTasksWorkspace'
    );
    if (!verdict.allowed)
      return { ok: false, status: 403, body: { error: 'Forbidden' } };
    return { ok: true, auth: { actorId, profileId: profile.id } };
  },
};

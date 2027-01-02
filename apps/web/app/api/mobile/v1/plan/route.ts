import { NextResponse } from 'next/server';
import { type AccessPolicy, defineRoute } from '@/lib/api/route-pipeline';
import { readMobilePlan } from '@/lib/mobile/plan.server';
import { resolveMobileReadyProfile } from '@/lib/mobile/ready-profile-route';

export const runtime = 'nodejs';

const access: AccessPolicy<{ userId: string }> = {
  name: 'mobile-plan',
  async authorize(request) {
    const authorization = request.headers.get('authorization');
    if (!authorization || !/^Bearer \S+$/iu.test(authorization))
      return { ok: false, status: 401, body: { error: 'Unauthorized' } };
    const resolved = await resolveMobileReadyProfile(
      new Request(request.url, { headers: { authorization } })
    );
    return resolved.ok
      ? { ok: true, auth: { userId: resolved.context.clerkUserId } }
      : {
          ok: false,
          status: resolved.response.status,
          body: await resolved.response.json(),
        };
  },
};

/** The plan, this week's messages and the renewal, for the signed-in artist. */
export const GET = defineRoute(
  { route: '/api/mobile/v1/plan', access },
  async ({ auth }) => NextResponse.json(await readMobilePlan(auth.userId))
);

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { type AccessPolicy, defineRoute } from '@/lib/api/route-pipeline';
import { resolveMobileReadyProfile } from '@/lib/mobile/ready-profile-route';
import { reviewEvent } from '@/lib/tour-dates/event-review.server';

export const runtime = 'nodejs';

const access: AccessPolicy<{ profileId: string; handle: string | null }> = {
  name: 'mobile-calendar-owner',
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
    const { profile } = resolved.context;
    return {
      ok: true,
      auth: {
        profileId: profile.id,
        handle: profile.usernameNormalized ?? profile.username,
      },
    };
  },
};

export const POST = defineRoute(
  {
    route: '/api/mobile/v1/calendar/events/[id]/decision',
    access,
    body: {
      schema: z.strictObject({ decision: z.enum(['confirm', 'reject']) }),
      maxBodySize: 1024,
      redactParseErrors: true,
    },
  },
  async ({ auth, body }, context: { params: Promise<{ id: string }> }) => {
    const { id } = await context.params;
    const result = await reviewEvent(
      auth,
      id,
      body.decision === 'confirm' ? 'confirmed' : 'rejected',
      'route'
    );
    return result.ok
      ? NextResponse.json(result)
      : NextResponse.json({ error: 'Event not found' }, { status: 404 });
  }
);

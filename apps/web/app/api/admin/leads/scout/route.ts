import { NextResponse } from 'next/server';
import { z } from 'zod';
import { operatorAccess } from '@/lib/api/route-access';
import { defineRoute } from '@/lib/api/route-pipeline';
import { scoutCommand } from '@/lib/leads/scout';
import { listScoutRows, saveScoutReview } from '@/lib/leads/scout-store.server';
import { adminCostRateLimit } from '@/lib/rate-limit';

const config = {
  route: '/api/admin/leads/scout',
  access: operatorAccess({ session: 'fresh' }),
  rateLimit: adminCostRateLimit,
};
const ids = z.array(z.uuid()).min(1).max(100);

export const GET = defineRoute(config, async ({ request, auth }) => {
  const actor = auth.actorUserId ?? auth.userId;
  if (!actor)
    return NextResponse.json({ error: 'Sign in again.' }, { status: 401 });
  const parsed = ids.safeParse(request.nextUrl.searchParams.getAll('id'));
  if (!parsed.success)
    return NextResponse.json(
      { error: 'Select up to 100 leads.' },
      { status: 400 }
    );
  return NextResponse.json({ rows: await listScoutRows(actor, parsed.data) });
});

export const POST = defineRoute(
  {
    ...config,
    body: { schema: scoutCommand, maxBodySize: 16384, redactParseErrors: true },
  },
  async ({ auth, body }) => {
    const actor = auth.actorUserId ?? auth.userId;
    if (!actor)
      return NextResponse.json({ error: 'Sign in again.' }, { status: 401 });
    const result = await saveScoutReview(actor, body);
    return NextResponse.json(result, { status: 'error' in result ? 409 : 200 });
  }
);

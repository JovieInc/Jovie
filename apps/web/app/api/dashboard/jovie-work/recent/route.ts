import { NextRequest, NextResponse } from 'next/server';
import { loadJovieWorkRecordFeed } from '@/lib/activity/jovie-work-record.server';
import { loadJovieWorkFeed } from '@/lib/activity/load-jovie-work-feed';
import { withDashboardRoute } from '@/lib/api/with-dashboard-route';
import { captureError } from '@/lib/error-tracking';
import { recentJovieWorkQuerySchema } from '@/lib/validation/schemas/dashboard/jovie-work';

const CACHE_HEADERS = {
  'Cache-Control': 'private, no-store',
} as const;

export const GET = withDashboardRoute(async (ctx, request: NextRequest) => {
  const { searchParams } = new URL(request.url);
  const parsed = recentJovieWorkQuerySchema.safeParse({
    profileId: searchParams.get('profileId') ?? undefined,
    phase: searchParams.get('phase') ?? undefined,
    limit: searchParams.get('limit') ?? undefined,
    range: searchParams.get('range') ?? undefined,
    include: searchParams.get('include') ?? undefined,
    result: searchParams.get('result') ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid jovie work feed request' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { limit, range, profileId, phase, include, result } = parsed.data;

  if (profileId && profileId !== ctx.profile.id) {
    return NextResponse.json(
      { error: 'Profile context changed. Reload your inbox.' },
      { status: 409, headers: CACHE_HEADERS }
    );
  }

  try {
    const input = {
      userId: ctx.user.id,
      creatorProfileId: ctx.profile.id,
      limit,
      range,
      phase,
    };
    const body =
      include || result
        ? await loadJovieWorkRecordFeed({ ...input, result })
        : { items: await loadJovieWorkFeed(input) };

    return NextResponse.json(body, { status: 200, headers: CACHE_HEADERS });
  } catch (error) {
    await captureError('Jovie work feed fetch failed', error, {
      route: '/api/dashboard/jovie-work/recent',
      method: 'GET',
      profileId: ctx.profile.id,
    });

    return NextResponse.json(
      { error: 'Failed to load Jovie work feed' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
});

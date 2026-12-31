import { NextResponse } from 'next/server';
import { OPT_OUT_COOKIE } from '@/lib/acquisition/synthetic-traffic';
import { defineRoute, publicAccess } from '@/lib/api/route-pipeline';

// Open /api/synthetic/opt-out once in the agent's browser before navigating.
// Same-origin session cookie only. Never redirect to a caller-supplied URL.
export const GET = defineRoute(
  { route: '/api/synthetic/opt-out', access: publicAccess() },
  () => {
    const response = new NextResponse(
      'Audience tracking disabled for this browser session.',
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
    response.cookies.set(OPT_OUT_COOKIE, '1', {
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
    });
    return response;
  }
);

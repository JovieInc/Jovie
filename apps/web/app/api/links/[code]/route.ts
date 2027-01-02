import { NextResponse } from 'next/server';
import { defineRoute } from '@/lib/api/route-pipeline';
import {
  type SignedInRouteInput,
  signedInAccess,
} from '@/lib/api/signed-in-access';
import { takeDownInternalSmartLink } from '@/lib/smart-link-mvp/takedown.server';

export const runtime = 'nodejs';

async function deleteHandler(
  { auth }: SignedInRouteInput,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const removed = await takeDownInternalSmartLink({
    code,
    userId: auth.userId,
  });
  // One answer for "no such link" and "not yours", so a code proves nothing.
  return removed
    ? NextResponse.json({ status: 'removed', code })
    : NextResponse.json({ status: 'not_found' }, { status: 404 });
}

/**
 * Take down a Jovie link that a Jovie team account made, because the artist
 * asked. Anyone else's link goes through the operator takedown
 * (`/api/admin/moderation`).
 */
export const DELETE = defineRoute(
  { route: '/api/links/[code]', access: signedInAccess() },
  deleteHandler
);

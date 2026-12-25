import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  type OperatorRouteInput,
  operatorAccess,
} from '@/lib/api/route-access';
import { defineRoute } from '@/lib/api/route-pipeline';
import { requestMoreProof } from '@/lib/claim/artist-proof.server';

export const runtime = 'nodejs';

const profileIdSchema = z.uuid();

/** Admin: ask the artist for more proof. Decides nothing and refunds nothing. */
export const POST = defineRoute(
  {
    route: '/api/admin/claim-verifications/[profileId]/more-proof',
    access: operatorAccess(),
  },
  async (
    _input: OperatorRouteInput,
    context: { params: Promise<{ profileId: string }> }
  ) => {
    const profileId = profileIdSchema.safeParse(
      (await context.params).profileId
    );
    if (!profileId.success) {
      return NextResponse.json({ error: 'not_found' }, { status: 404 });
    }
    return (await requestMoreProof(profileId.data))
      ? NextResponse.json({ ok: true })
      : NextResponse.json({ error: 'no_proof_waiting' }, { status: 409 });
  }
);

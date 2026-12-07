import { NextResponse } from 'next/server';
import { defineRoute, type RouteHandlerInput } from '@/lib/api/route-pipeline';
import { dbApprovalQueueStore } from '@/lib/approvals/queue-store.server';
import { captureError } from '@/lib/error-tracking';
import {
  type MobileApprovalAccess,
  mobileApprovalAccess,
  mobileApprovalEnvelope,
} from '@/lib/mobile/approvals';

export const runtime = 'nodejs';

const route = '/api/mobile/v1/approvals';

/** v1 mobile list envelope: contract, workspace, pendingCount, and ApprovalItem[]. */
async function listApprovals({
  auth,
  responseHeaders,
}: RouteHandlerInput<MobileApprovalAccess>) {
  try {
    const open = await dbApprovalQueueStore.listOpen(auth.scope);
    return NextResponse.json(mobileApprovalEnvelope(auth.scope, open), {
      headers: responseHeaders,
    });
  } catch (error) {
    await captureError('Mobile approvals list failed', error, { route });
    return NextResponse.json(
      { error: 'Approvals unavailable' },
      { status: 503, headers: responseHeaders }
    );
  }
}

export const GET = defineRoute(
  { route, access: mobileApprovalAccess },
  listApprovals
);

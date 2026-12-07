import { NextResponse } from 'next/server';
import { defineRoute, type RouteHandlerInput } from '@/lib/api/route-pipeline';
import type { ApprovalQueueIdentity } from '@/lib/approvals/queue';
import { dbApprovalQueueStore } from '@/lib/approvals/queue-store.server';
import { captureError } from '@/lib/error-tracking';
import {
  mobileApprovalAccess,
  mobileApprovalEnvelope,
} from '@/lib/mobile/approvals';

export const runtime = 'nodejs';

const route = '/api/mobile/v1/approvals';

/** v1 mobile list envelope: contract, workspace, pendingCount, and ApprovalItem[]. */
async function listApprovals({
  auth,
  responseHeaders,
}: RouteHandlerInput<ApprovalQueueIdentity>) {
  try {
    const open = await dbApprovalQueueStore.listOpen(auth);
    return NextResponse.json(mobileApprovalEnvelope(auth, open), {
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

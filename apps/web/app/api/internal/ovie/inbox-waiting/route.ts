import { NextResponse } from 'next/server';
import { listFounderAsksWaiting } from '@/lib/approvals/inbox-waiting.server';
import { captureError } from '@/lib/error-tracking';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import { verifySummerOidcRequest } from '@/lib/ovie/summer-oidc.server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Founder asks open 15+ minutes, for Summer's one inbox-waiting text (JOV-17685). Read only. */
export async function GET(request: Request): Promise<NextResponse> {
  if (!(await verifySummerOidcRequest(request))) {
    return NextResponse.json(
      { error: 'unauthorized' },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }
  try {
    const items = await listFounderAsksWaiting(new Date());
    return NextResponse.json({ items }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    await captureError('Inbox waiting read failed', error, {
      route: '/api/internal/ovie/inbox-waiting',
    });
    return NextResponse.json(
      { error: 'inbox_waiting_unavailable' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }
}

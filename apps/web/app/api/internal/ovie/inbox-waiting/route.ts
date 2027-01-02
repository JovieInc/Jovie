import { NextResponse } from 'next/server';
import { defineRoute } from '@/lib/api/route-pipeline';
import { summerOidcAccess } from '@/lib/api/summer-oidc-access';
import { listFounderAsksWaiting } from '@/lib/approvals/inbox-waiting.server';
import { captureError } from '@/lib/error-tracking';
import { NO_STORE_HEADERS } from '@/lib/http/headers';

export const runtime = 'nodejs';

const ROUTE = '/api/internal/ovie/inbox-waiting';

/** Founder asks open 15+ minutes, for Summer's one inbox-waiting text (JOV-17685). Read only. */
export const GET = defineRoute(
  { route: ROUTE, access: summerOidcAccess() },
  async () => {
    try {
      const items = await listFounderAsksWaiting(new Date());
      return NextResponse.json({ items }, { headers: NO_STORE_HEADERS });
    } catch (error) {
      await captureError('Inbox waiting read failed', error, { route: ROUTE });
      return NextResponse.json(
        { error: 'inbox_waiting_unavailable' },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }
  }
);

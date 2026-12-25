import { NextResponse } from 'next/server';
import { cronBearerAccess } from '@/lib/api/cron-bearer-access';
import { defineRoute } from '@/lib/api/route-pipeline';
import { teleprompterTakeErrorResponse } from '@/lib/teleprompter/takes/route-error';
import { readTakeUsage } from '@/lib/teleprompter/takes/usage';

export const runtime = 'nodejs';

const ROUTE = '/api/internal/teleprompter-takes/usage';

/** How many creators save Studio takes, and how recently. Totals only. */
export const GET = defineRoute(
  { route: ROUTE, access: cronBearerAccess(ROUTE) },
  async ({ responseHeaders }) => {
    try {
      return NextResponse.json(await readTakeUsage(), {
        headers: responseHeaders,
      });
    } catch (error) {
      return teleprompterTakeErrorResponse(error, ROUTE);
    }
  }
);

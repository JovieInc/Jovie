import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import { verifySummerOidcRequest } from '@/lib/ovie/summer-oidc.server';

export const runtime = 'nodejs';

function json(body: Readonly<Record<string, unknown>>, status: number) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

/**
 * Summer OIDC authenticates the relay, not the founder or a relayed decision.
 * Keep this write path closed until it can independently verify and atomically
 * consume a founder authorization bound to the exact card and decision.
 */
export async function POST(
  request: Request,
  _context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  if (!(await verifySummerOidcRequest(request))) {
    return json({ error: 'unauthorized' }, 401);
  }
  return json({ error: 'founder_authorization_required' }, 403);
}

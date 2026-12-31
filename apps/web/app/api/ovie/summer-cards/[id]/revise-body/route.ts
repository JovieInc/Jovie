import { NextResponse } from 'next/server';
import { z } from 'zod';
import { CopyFloorViolationError } from '@/lib/copy/outbound-floor';
import { reviseCustomerVoiceReplySummerCard } from '@/lib/customer-voice/reply.server';
import { captureError } from '@/lib/error-tracking';
import { parseJsonBody } from '@/lib/http/parse-json';
import { authorizeSummerControl } from '@/lib/ovie/control';
import { resolveOviePrincipal } from '@/lib/ovie/mcp/principal';
import { SUMMER_CARD_ID_PATTERN } from '@/lib/ovie/summer-cards';

export const runtime = 'nodejs';

const ROUTE = '/api/ovie/summer-cards/[id]/revise-body';
const headers = { 'Cache-Control': 'private, no-store' } as const;

const bodySchema = z
  .object({
    text: z.string().trim().min(2).max(4000),
  })
  .strict();

function json(body: Readonly<Record<string, unknown>>, status: number) {
  return NextResponse.json(body, { status, headers });
}

/** Founder edits the outbound draft on a pending customer-voice-reply card. */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  let principal;
  try {
    principal = await resolveOviePrincipal(request);
  } catch {
    return json({ error: 'summer_cards_unavailable' }, 503);
  }
  const gate = authorizeSummerControl(principal);
  if (!gate.ok) {
    return json(
      { error: gate.status === 401 ? 'unauthorized' : 'forbidden' },
      gate.status
    );
  }

  const { id } = await context.params;
  if (!SUMMER_CARD_ID_PATTERN.test(id)) {
    return json({ error: 'not_found' }, 404);
  }

  const body = await parseJsonBody<unknown>(request, {
    route: ROUTE,
    headers,
    maxBodySize: 8 * 1024,
  });
  if (!body.ok) return body.response;
  const parsed = bodySchema.safeParse(body.data);
  if (!parsed.success) {
    return json({ error: 'invalid_body' }, 422);
  }

  try {
    const result = await reviseCustomerVoiceReplySummerCard(
      id,
      parsed.data.text
    );
    if (result.status === 'revised') {
      return json({ status: 'revised' }, 200);
    }
    return json({ error: result.code }, result.httpStatus);
  } catch (error) {
    if (error instanceof CopyFloorViolationError) {
      return json({ error: 'copy_floor', rules: error.rules }, 422);
    }
    await captureError('Customer voice reply revise failed', error, {
      route: ROUTE,
    });
    return json({ error: 'summer_cards_unavailable' }, 503);
  }
}

import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  customerReplySchema,
  prepareCustomerReply,
  prepareCustomerReplySchema,
  sendApprovedCustomerReply,
} from '@/lib/customer-voice/reply.server';
import { captureError } from '@/lib/error-tracking';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import { parseJsonBody } from '@/lib/http/parse-json';
import { verifySummerOidcRequest } from '@/lib/ovie/summer-oidc.server';

function json(body: Readonly<Record<string, unknown>>, status: number) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

/**
 * Summer sends one reply from an exact outbound card approved through Ovie.
 * The recipient is always the item's original sender, and the approval is
 * independently bound to this item, purpose, recipient, draft, and expiry.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  if (!(await verifySummerOidcRequest(request))) {
    return json({ error: 'unauthorized' }, 401);
  }
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return json({ error: 'invalid_id' }, 400);
  }
  const body = await parseJsonBody<unknown>(request, {
    headers: NO_STORE_HEADERS,
    maxBodySize: 32 * 1024,
    redactParseErrors: true,
    route: '/api/internal/ovie/customer-voice/[id]/reply',
  });
  if (!body.ok) return body.response;
  const prepare = prepareCustomerReplySchema.safeParse(body.data);
  const input = customerReplySchema.safeParse(body.data);
  if (!prepare.success && !input.success)
    return json({ error: 'invalid_body' }, 400);

  try {
    if (prepare.success) {
      const { httpStatus, ...result } = await prepareCustomerReply(
        id,
        prepare.data.text
      );
      return json(result, httpStatus);
    }
    if (!input.success) return json({ error: 'invalid_body' }, 400);
    const result = await sendApprovedCustomerReply(id, input.data);
    if (result.status === 'sent') {
      return json({ status: 'sent', sentAt: result.sentAt }, 200);
    }
    return json({ error: result.code }, result.httpStatus);
  } catch (error) {
    await captureError('Customer voice reply failed', error, {
      route: '/api/internal/ovie/customer-voice/[id]/reply',
    });
    return json({ error: 'reply_unavailable' }, 503);
  }
}

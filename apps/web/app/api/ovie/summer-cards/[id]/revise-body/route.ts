import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ovieFounderAccess } from '@/lib/api/ovie-founder-access';
import { defineRoute } from '@/lib/api/route-pipeline';
import { CopyFloorViolationError } from '@/lib/copy/outbound-floor';
import { captureError } from '@/lib/error-tracking';
import { reviseCustomerVoiceReplySummerCard } from '@/lib/ovie/summer-card-filing.server';
import { SUMMER_CARD_ID_PATTERN } from '@/lib/ovie/summer-cards';

export const runtime = 'nodejs';

const ROUTE = '/api/ovie/summer-cards/[id]/revise-body';

const bodySchema = z
  .object({
    text: z.string().trim().min(2).max(4000),
  })
  .strict();

type Context = { readonly params: Promise<{ id: string }> };

/** Founder edits the outbound draft on a pending customer-voice-reply card. */
export const POST = defineRoute(
  {
    route: ROUTE,
    access: ovieFounderAccess(),
    body: {
      schema: bodySchema,
      maxBodySize: 8 * 1024,
      invalidBody: () => ({ error: 'invalid_body' }),
    },
    legacy: { unhandledErrors: 'rethrow' },
  },
  async ({ body, auth }, context: Context) => {
    // Rewriting an outbound draft is a write. A read-scoped OAuth token never edits.
    if (!auth.scopes.includes('ovie:write')) {
      return NextResponse.json({ error: 'forbidden' }, { status: 403 });
    }
    const { id } = await context.params;
    if (!SUMMER_CARD_ID_PATTERN.test(id)) {
      return NextResponse.json({ error: 'not_found' }, { status: 404 });
    }

    try {
      const result = await reviseCustomerVoiceReplySummerCard(id, body.text);
      if (result.status === 'revised') {
        return NextResponse.json({ status: 'revised' }, { status: 200 });
      }
      return NextResponse.json(
        { error: result.code },
        { status: result.httpStatus }
      );
    } catch (error) {
      if (error instanceof CopyFloorViolationError) {
        return NextResponse.json(
          { error: 'copy_floor', rules: error.rules },
          { status: 422 }
        );
      }
      await captureError('Customer voice reply revise failed', error, {
        route: ROUTE,
      });
      return NextResponse.json(
        { error: 'summer_cards_unavailable' },
        { status: 503 }
      );
    }
  }
);

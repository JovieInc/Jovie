import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  type OperatorRouteInput,
  operatorAccess,
} from '@/lib/api/route-access';
import { defineRoute } from '@/lib/api/route-pipeline';
import {
  DESIGN_REVIEW_INBOX_CATALOG,
  getDesignReviewInboxItem,
} from '@/lib/ovie/design-review-inbox/catalog';
import { dispatchDesignReviewFeedback } from '@/lib/ovie/design-review-inbox/dispatch-feedback.server';
import {
  readDesignReviewFeedbackReceipt,
  storeDesignReviewFeedbackReceipt,
} from '@/lib/ovie/design-review-inbox/feedback-store.server';
import {
  designReviewFeedbackBodySchema,
  validateDesignReviewMarks,
} from '@/lib/ovie/design-review-inbox/validate-feedback';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'private, no-store' } as const;

async function getDesignReviewHandler({ request }: OperatorRouteInput<void>) {
  const itemId = new URL(request.url).searchParams.get('item') ?? undefined;
  const selected = itemId ? getDesignReviewInboxItem(itemId) : null;
  if (itemId && !selected) {
    return NextResponse.json(
      { error: 'not_found', message: 'Capture item not found.' },
      { status: 404, headers }
    );
  }

  return NextResponse.json(
    {
      items: DESIGN_REVIEW_INBOX_CATALOG,
      selected: selected ?? DESIGN_REVIEW_INBOX_CATALOG[0] ?? null,
    },
    { headers }
  );
}

async function postDesignReviewFeedbackHandler({
  request,
  body,
}: OperatorRouteInput<z.infer<typeof designReviewFeedbackBodySchema>>) {
  const existing = await readDesignReviewFeedbackReceipt(body.actionId);
  if (existing) {
    return NextResponse.json(
      { receipt: existing, duplicate: true },
      { status: 200, headers }
    );
  }

  const item = getDesignReviewInboxItem(body.itemId);
  if (!item) {
    return NextResponse.json(
      { error: 'not_found', message: 'Capture item not found.' },
      { status: 404, headers }
    );
  }

  const markError = validateDesignReviewMarks(body);
  if (markError) {
    return NextResponse.json(
      { error: 'invalid_marks', message: markError },
      { status: 422, headers }
    );
  }

  const origin = new URL(request.url).origin;
  const delivery = await dispatchDesignReviewFeedback({
    item,
    draft: body,
    origin,
  });

  if (delivery.linear === 'failed' && delivery.pr === 'failed') {
    return NextResponse.json(
      {
        error: 'delivery_failed',
        message:
          'Could not deliver feedback. Check Linear and GitHub configuration.',
        delivery,
      },
      { status: 503, headers }
    );
  }

  const receipt = {
    contract: body.contract,
    actionId: body.actionId,
    itemId: body.itemId,
    ack: true as const,
    delivery,
  };
  await storeDesignReviewFeedbackReceipt(receipt);
  return NextResponse.json({ receipt }, { status: 200, headers });
}

export const GET = defineRoute(
  {
    route: '/api/ovie/design-review',
    // Reading never needs the passkey. Sending feedback, below, does.
    access: operatorAccess({ purpose: 'read' }),
  },
  getDesignReviewHandler
);

export const POST = defineRoute(
  {
    route: '/api/ovie/design-review',
    access: operatorAccess({ session: 'fresh' }),
    body: { schema: designReviewFeedbackBodySchema },
  },
  postDesignReviewFeedbackHandler
);

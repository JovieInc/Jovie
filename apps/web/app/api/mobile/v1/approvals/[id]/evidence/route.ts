import { NextResponse } from 'next/server';
import { z } from 'zod';
import { defineRoute } from '@/lib/api/route-pipeline';
import { dbApprovalQueueStore } from '@/lib/approvals/queue-store.server';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import {
  mobileApprovalAccess,
  mobileDesignFrame,
} from '@/lib/mobile/approvals';
import { readDesignCandidateImage } from '@/lib/ovie/design-candidates.server';
import { summerCardRevision } from '@/lib/ovie/summer-card-digest';
import { getSummerCard } from '@/lib/ovie/summer-cards.server';

export const runtime = 'nodejs';

const route = '/api/mobile/v1/approvals/[id]/evidence';

function notFound() {
  return NextResponse.json(
    { error: 'not_found' },
    { status: 404, headers: NO_STORE_HEADERS }
  );
}

/** The private Pen frame attached to the current, open Operator approval. */
export const GET = defineRoute(
  { route, access: mobileApprovalAccess },
  async ({ request, auth }, context: { params: Promise<{ id: string }> }) => {
    if (auth.scope.workspace !== 'ov') return notFound();
    const { id } = await context.params;
    const revision = new URL(request.url).searchParams.get('revision');
    if (
      !z.uuid().safeParse(id).success ||
      !revision ||
      !/^[a-f0-9]{32}$/u.test(revision)
    ) {
      return notFound();
    }

    const open = await dbApprovalQueueStore.listOpen(auth.scope);
    const item = open.find(row => row.id === id && row.revision === revision);
    if (!item) return notFound();
    const attached = mobileDesignFrame(item);
    if (!attached) return notFound();

    // The source can change before the next queue reconciliation.
    const card = await getSummerCard(item.sourceRef);
    if (!card || summerCardRevision(card) !== revision) return notFound();
    const current = mobileDesignFrame(item, card);
    if (!current || current.image !== attached.image) return notFound();

    const blob = await readDesignCandidateImage(
      current.requestId,
      current.candidate,
      current.image
    );
    if (!blob?.stream) return notFound();
    return new Response(blob.stream, {
      headers: {
        ...NO_STORE_HEADERS,
        'Content-Type': 'image/png',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }
);

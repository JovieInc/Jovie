import { NextResponse } from 'next/server';
import { claimDecisionResponse } from '@/lib/claim/claim-verification-http';
import {
  decideClaimVerification,
  profileIdFromClaimCardKey,
} from '@/lib/claim/claim-verification-review.server';
import { captureError, captureWarning } from '@/lib/error-tracking';
import { parseJsonBody } from '@/lib/http/parse-json';
import { authorizeSummerControl } from '@/lib/ovie/control';
import { recordOvieInboxDecision } from '@/lib/ovie/inbox.server';
import { extractBearer } from '@/lib/ovie/mcp/oauth';
import { resolveOviePrincipal } from '@/lib/ovie/mcp/principal';
import { requireOvieApiAccess } from '@/lib/ovie/privacy-lock/access';
import {
  SUMMER_CARD_ID_PATTERN,
  summerCardDecisionSchema,
} from '@/lib/ovie/summer-cards';
import {
  decideSummerCard,
  getSummerCard,
} from '@/lib/ovie/summer-cards.server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ROUTE = '/api/ovie/summer-cards/[id]/decision';
const headers = { 'Cache-Control': 'private, no-store' } as const;

function json(body: Readonly<Record<string, unknown>>, status: number) {
  return NextResponse.json(body, { status, headers });
}

/**
 * Founder decision on a Summer card. Recording is the whole effect: Jovie never
 * sends outbound or spends from here; Summer reads the decision and acts.
 *
 * One exception, owned by Jovie itself: claim-verification cards
 * (`claim-verification_<profileId>`). The founder's explicit click applies the
 * decision first (approve links the artist; reject refunds the first month and
 * cancels), and the card is only marked decided after that succeeds, so a
 * failure leaves the card pending and retryable.
 */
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
  // Recording a decision is a write. A read-scoped OAuth token never decides.
  if (!principal.scopes.includes('ovie:write')) {
    return json({ error: 'forbidden' }, 403);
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
  const parsed = summerCardDecisionSchema.safeParse(body.data);
  if (!parsed.success) {
    return json({ error: 'invalid_decision' }, 422);
  }

  try {
    const existing = await getSummerCard(id);
    const comment =
      (existing?.buyerScreenshot
        ? parsed.data.comment
        : parsed.data.comment?.trim()) || null;
    const claimProfileId =
      existing?.status === 'pending'
        ? profileIdFromClaimCardKey(existing.idempotencyKey)
        : null;
    if (claimProfileId) {
      // Claim decisions link an artist identity or refund and cancel a
      // subscription: same privileged gate (fresh passkey step-up) as
      // /api/admin/claim-verifications. Write-scoped bearer tokens are
      // already founder-issued machine credentials.
      if (!extractBearer(request.headers.get('authorization'))) {
        const denied = await requireOvieApiAccess({ privileged: true });
        if (denied) return denied;
      }
      const claim = await decideClaimVerification({
        profileId: claimProfileId,
        decision: parsed.data.decision,
        reason: comment,
        decidedBy: principal.email ?? principal.subject ?? null,
        fromCard: true,
      });
      // Already decided elsewhere still closes the card; real failures don't.
      if (claim.outcome !== 'decided' && claim.outcome !== 'not_pending') {
        // The founder answered and nothing was saved. Someone has to fix why.
        await captureWarning('Claim decision refused', undefined, {
          route: ROUTE,
          cardId: id,
          decision: parsed.data.decision,
          outcome: claim.outcome,
        });
        return claimDecisionResponse(claim);
      }
    }

    const result = await decideSummerCard({
      id,
      decision: parsed.data.decision,
      comment,
      decidedBy: principal.email ?? principal.subject ?? null,
    });
    if (result.outcome === 'not_found') {
      return json({ error: 'not_found' }, 404);
    }
    if (result.outcome === 'already_decided') {
      return json({ error: 'already_decided', card: result.card }, 409);
    }
    // The queue closes this card's item and refills once; the response
    // carries the new Inbox so the client needs no poll (JOV-16598).
    const bearer = extractBearer(request.headers.get('authorization'));
    const inbox = await recordOvieInboxDecision({
      cardId: id,
      decision: parsed.data.decision,
      via: bearer ? 'app' : 'web',
    });
    const body = inbox ? { card: result.card, inbox } : { card: result.card };
    return json(body, 200);
  } catch (error) {
    await captureError('Summer card decision failed', error, { route: ROUTE });
    return json({ error: 'summer_cards_unavailable' }, 503);
  }
}

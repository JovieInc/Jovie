import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { activateTrial } from '@/app/onboarding/actions/activate-trial';
import { getCachedAuth } from '@/lib/auth/cached';
import { isWaitlistApprovedUserStatus } from '@/lib/auth/canonical-user-state';
import { getDbUser } from '@/lib/auth/session';
import { decodeToolEvents } from '@/lib/chat/tool-events';
import { db } from '@/lib/db';
import {
  chatAuditLog,
  chatConversations,
  chatMessages,
} from '@/lib/db/schema/chat';
import { captureError } from '@/lib/error-tracking';
import { parsePostKeepEnrichmentFromBody } from '@/lib/onboarding/apply-post-keep-enrichment';
import { materializeClaimedOnboardingProfile } from '@/lib/onboarding/claim-profile';
import {
  isClaimAccessControlled,
  linkClaimReplaysBestEffort,
} from '@/lib/onboarding/claim-side-effects';
import {
  createWaitlistReceiptOrThrow,
  hasWaitlistIntakeIdentity,
  WaitlistIntakeRequiredError,
  WaitlistPersistenceError,
} from '@/lib/onboarding/claim-waitlist-receipt';
import { findUnfinishedOnboardingConversation } from '@/lib/onboarding/finished-interview.server';
import { isOnboardingOwnershipError } from '@/lib/onboarding/ownership-gate';
import type { PostKeepEnrichmentNotes } from '@/lib/onboarding/post-keep-enrichment-notes';
import {
  clearOnboardingSessionCookie,
  getCurrentOnboardingSessionId,
} from '@/lib/onboarding/session';
import { SpotifyProfileIdentityConflictError } from '@/lib/profile/spotify-profile-identity';
import { extractClientIPFromRequest } from '@/lib/utils/ip-extraction';
import { logger } from '@/lib/utils/logger';
import type { WaitlistAccessRequestResult } from '@/lib/waitlist/access-request';
import { AdmissionUndecidedError } from '@/lib/waitlist/golden-path-admission';
import { readHeldAccountOptions } from '@/lib/waitlist/held-admission';
import {
  isWaitlistApprovedStatus,
  isWaitlistPendingStatus,
} from '@/lib/waitlist/state-machine';

export const runtime = 'nodejs';

type ClaimedProfilePayload = Awaited<
  ReturnType<typeof materializeClaimedOnboardingProfile>
>;

function profilePayload(
  profile: ClaimedProfilePayload | null
): { profile: ClaimedProfilePayload } | Record<string, never> {
  return profile?.profileId ? { profile } : {};
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * JOV-8068: the only signal that may authorize a handoff off /start is a
 * durable, server-verified terminal next-step decision written by
 * `proposeNextStep`. Transcript ownership (`claimed > 0` / `alreadyClaimed`)
 * is not proof the interview finished. `needs_more_info` is not terminal —
 * the latest succeeded decision must be `instant_access` or `waitlist`.
 */
function deriveTerminalDecisionKind(
  rows: readonly { toolCalls: unknown }[]
): 'instant_access' | 'waitlist' | null {
  const events = rows.flatMap(row => decodeToolEvents(row.toolCalls).events);
  for (const event of events.toReversed()) {
    if (event.toolName !== 'proposeNextStep' || event.state !== 'succeeded') {
      continue;
    }
    const output = isRecord(event.output) ? event.output : null;
    if (output?.action !== 'propose_next_step') continue;
    const decision = isRecord(output.decision) ? output.decision : null;
    return decision?.kind === 'instant_access' || decision?.kind === 'waitlist'
      ? decision.kind
      : null;
  }
  return null;
}

async function loadConversationMessageRows(conversationId: string) {
  return db
    .select({ toolCalls: chatMessages.toolCalls })
    .from(chatMessages)
    .where(eq(chatMessages.conversationId, conversationId))
    .orderBy(chatMessages.createdAt);
}

interface ClaimHandoff {
  readonly profileError?: {
    readonly errorCode: string;
    readonly message: string;
  };
  readonly profile: ClaimedProfilePayload | null;
  readonly waitlist: WaitlistAccessRequestResult | null;
  readonly waitlistIntakeRequired: boolean;
  /** Admitted by the golden path, page private until ownership is proven. */
  readonly proofPending?: boolean;
  readonly handleReservationFailed?: boolean;
  /** The signup checks gave no answer; nothing was recorded, so retry. */
  readonly admissionPending?: boolean;
}

const EMPTY_CLAIM_HANDOFF: ClaimHandoff = {
  profile: null,
  waitlist: null,
  waitlistIntakeRequired: false,
};

/** Opens the account: writes the profile and starts the trial we publish. */
async function admitWithProfile(params: {
  readonly appUserId: string;
  readonly conversationId: string;
  readonly ipAddress: string | null;
  readonly userAgent: string | null;
}): Promise<ClaimHandoff> {
  // Account approval is never proof of a newly selected identity.
  const profile = await materializeClaimedOnboardingProfile({
    userId: params.appUserId,
    conversationId: params.conversationId,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
    visibility: 'unproven',
  });
  // Once per account, never over a paid plan, and never throws.
  if (profile.profileId) await activateTrial(params.appUserId);
  return {
    profile,
    waitlist: null,
    waitlistIntakeRequired: false,
    ...(profile.proofPending ? { proofPending: true } : {}),
  };
}

async function resolveClaimHandoff(params: {
  readonly appUserId: string;
  readonly conversationId: string;
  readonly messageRows: readonly { toolCalls: unknown }[];
  readonly mustWaitlist: boolean;
  readonly ipAddress: string | null;
  readonly userAgent: string | null;
  readonly enrichment: PostKeepEnrichmentNotes | null;
}): Promise<ClaimHandoff> {
  if (!params.mustWaitlist) {
    // A retry, a recovered response or an already-approved user must not
    // publish what a golden-path admission left private.
    return admitWithProfile(params);
  }

  let waitlist: WaitlistAccessRequestResult;
  try {
    waitlist = await createWaitlistReceiptOrThrow({
      appUserId: params.appUserId,
      messageRows: params.messageRows,
      enrichment: params.enrichment,
    });
  } catch (error) {
    if (error instanceof WaitlistIntakeRequiredError) {
      return {
        profile: null,
        waitlist: null,
        waitlistIntakeRequired: true,
      };
    }
    if (error instanceof AdmissionUndecidedError) {
      await captureError(
        'Onboarding claim undecided: no signup checks',
        error,
        {
          route: '/api/onboarding/claim',
          method: 'POST',
        }
      );
      return { ...EMPTY_CLAIM_HANDOFF, admissionPending: true };
    }
    throw error;
  }

  if (isWaitlistPendingStatus(waitlist.status)) {
    // Hold jov.ie/<handle> while the decision is pending: write a hidden,
    // unclaimed profile row linked to the waitlist entry. Approval later
    // flips it public through the normal materialize path.
    let profile: ClaimedProfilePayload | null = null;
    try {
      profile = await materializeClaimedOnboardingProfile({
        userId: params.appUserId,
        conversationId: params.conversationId,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
        visibility: 'reserved',
        waitlistEntryId: waitlist.entryId,
      });
    } catch (error) {
      if (error instanceof SpotifyProfileIdentityConflictError) {
        return {
          profile: null,
          waitlist,
          waitlistIntakeRequired: false,
          profileError: { errorCode: error.errorCode, message: error.message },
        };
      }
      // Ownership violations still fail closed.
      if (isOnboardingOwnershipError(error)) throw error;
      // A failed reservation must not strand the durable waitlist receipt —
      // the claim retry re-attempts the hold. Profile stays null so the UI
      // never claims a handle it could not reserve.
      logger.warn('[onboarding/claim] waitlist handle reservation failed', {
        waitlistEntryId: waitlist.entryId,
      });
      await captureError(
        'Onboarding waitlist handle reservation failed',
        error,
        { route: '/api/onboarding/claim', method: 'POST' }
      );
      return {
        profile: null,
        waitlist,
        waitlistIntakeRequired: false,
        handleReservationFailed: true,
      };
    }
    return { profile, waitlist, waitlistIntakeRequired: false };
  }
  if (!isWaitlistApprovedStatus(waitlist.status)) {
    throw new WaitlistPersistenceError(
      new Error(`Unsupported waitlist status: ${waitlist.status}`)
    );
  }

  // Golden-path admission is account access, not proof of ownership: the page
  // stays private until the claim-verification review publishes it.
  return admitWithProfile(params);
}

function claimHandoffPayload(
  handoff: ClaimHandoff,
  terminalKind: 'instant_access' | 'waitlist' | null
) {
  // Checkout handoff requires a terminal instant-access outcome: a materialized
  // public profile and no pending waitlist receipt. A skipped materialization
  // (profileId null) or a durable waitlist entry never unlocks checkout.
  const readyForCheckout =
    terminalKind !== null &&
    !handoff.waitlist &&
    !handoff.profileError &&
    Boolean(handoff.profile?.profileId);
  return {
    ...(handoff.profileError
      ? {
          profileError: handoff.profileError,
          errorCode: handoff.profileError.errorCode,
          error: handoff.profileError.message,
        }
      : {}),
    ...(handoff.waitlist ? { waitlist: handoff.waitlist } : {}),
    ...(handoff.waitlistIntakeRequired ? { waitlistIntakeRequired: true } : {}),
    ...profilePayload(handoff.profile),
    ...(handoff.proofPending ? { proofPending: true } : {}),
    ...(handoff.admissionPending ? { admissionPending: true } : {}),
    ...(readyForCheckout ? { readyForCheckout: true } : {}),
  };
}

/**
 * An artist approved or paid after their receipt comes back with no session
 * cookie. Their interview is already finished and theirs, so complete it
 * instead of waiting for one more chat message. An artist our own checks held
 * is decided again here; if they are still held, nothing changes for them.
 */
async function claimForReturningArtist(params: {
  readonly appUserId: string;
  readonly ipAddress: string | null;
  readonly userAgent: string | null;
  readonly enrichment: PostKeepEnrichmentNotes | null;
}): Promise<NextResponse> {
  const nothingToClaim = NextResponse.json({ claimed: 0 });
  const dbUser = await getDbUser(params.appUserId);
  const pending = dbUser?.userStatus === 'waitlist_pending';
  if (!pending && !isWaitlistApprovedUserStatus(dbUser?.userStatus)) {
    return nothingToClaim;
  }
  // A new account may be pending before its first receipt.
  if (pending && !dbUser.waitlistEntryId) return nothingToClaim;
  const options = pending
    ? await readHeldAccountOptions(params.appUserId)
    : null;
  if (pending && !options?.hold) {
    return NextResponse.json({ claimed: 0, heldAction: 'support' });
  }
  const unfinished = options?.recheckAdmission
    ? NextResponse.json({ claimed: 0, heldAction: 'resume' })
    : nothingToClaim;
  const conversation = await findUnfinishedOnboardingConversation(
    params.appUserId
  );
  if (!conversation) return unfinished;
  const messageRows = await loadConversationMessageRows(conversation.id);
  const terminalKind = deriveTerminalDecisionKind(messageRows);
  if (!terminalKind) return unfinished;

  const handoff = await resolveClaimHandoff({
    ...params,
    conversationId: conversation.id,
    messageRows,
    mustWaitlist: pending,
  });
  if (pending && handoff.waitlistIntakeRequired) return unfinished;
  if (pending && handoff.waitlist) return nothingToClaim;
  return NextResponse.json(
    {
      claimed: 0,
      conversationId: conversation.id,
      alreadyClaimed: true,
      ...claimHandoffPayload(handoff, terminalKind),
    },
    { status: handoff.profileError ? 409 : 200 }
  );
}

/**
 * POST /api/onboarding/claim (JOV-2132).
 *
 * Called by the inline signup completion handler to associate any anonymous
 * onboarding chat transcript(s) with the freshly created app user.
 *
 * Flow:
 *  1. Require auth (must be called from an authenticated context — the user
 *     just signed up and Better Auth has provisioned the app user).
 *  2. Resolve the signed sessionId from the onboarding cookie.
 *  3. SELECT all chat_conversations rows where sessionId = ? AND userId IS NULL.
 *  4. If 1 row → UPDATE userId, record consent audit log entry.
 *  5. If 2+ rows → claim the most recent, mark others as discarded in audit log.
 *  6. If 0 rows, or no cookie → no-op success (idempotent), unless the account
 *     was admitted later and its finished interview is still unclaimed.
 *
 * The chat_conversations.session_id partial unique index prevents the same
 * sessionId from being claimed twice onto different users (constraint
 * violation surfaces as a friendly 409).
 *
 * Returns: `{ claimed: number, conversationId?: string, profile?: ... }`.
 */
export async function POST(req: Request) {
  try {
    // getCachedAuth().userId is the app `users.id` UUID. A valid Better Auth
    // session without a linked app user intentionally resolves to null.
    const { userId } = await getCachedAuth();
    if (!userId) {
      return NextResponse.json(
        { error: 'Unauthorized', errorCode: 'UNAUTHORIZED' },
        { status: 401 }
      );
    }

    let enrichment: PostKeepEnrichmentNotes | null = null;
    try {
      enrichment = parsePostKeepEnrichmentFromBody(await req.json());
    } catch {
      enrichment = null;
    }

    const ipAddress = extractClientIPFromRequest(req);
    const userAgent = req.headers.get('user-agent') ?? null;
    const returningArtist = {
      appUserId: userId,
      ipAddress,
      userAgent,
      enrichment,
    };

    const sessionId = await getCurrentOnboardingSessionId();
    if (!sessionId) {
      // No anonymous session to claim: a no-op unless the account was admitted
      // after its session was used up, so the client can always call this.
      return await claimForReturningArtist(returningArtist);
    }

    await linkClaimReplaysBestEffort(sessionId, userId);

    const currentDbUser = await getDbUser(userId);
    // Resuming setup can mint a fresh cookie. A saved hold still needs
    // today's server decision even when public signup is open.
    const accessControlled =
      (currentDbUser?.userStatus === 'waitlist_pending' &&
        Boolean(currentDbUser.waitlistEntryId)) ||
      (await isClaimAccessControlled());
    const alreadyApproved = isWaitlistApprovedUserStatus(
      currentDbUser?.userStatus
    );

    // Look up all unclaimed conversations tied to this sessionId.
    const candidates = await db
      .select({
        id: chatConversations.id,
        createdAt: chatConversations.createdAt,
      })
      .from(chatConversations)
      .where(
        and(
          eq(chatConversations.sessionId, sessionId),
          isNull(chatConversations.userId)
        )
      )
      .orderBy(desc(chatConversations.createdAt));

    if (candidates.length === 0) {
      // A committed first request can lose its response before the browser
      // receives the cookie clear. Recover the same user's claimed transcript
      // and rebuild the idempotent waitlist receipt instead of stalling.
      const [alreadyClaimed] = await db
        .select({ id: chatConversations.id })
        .from(chatConversations)
        .where(
          and(
            eq(chatConversations.sessionId, sessionId),
            eq(chatConversations.userId, userId)
          )
        )
        .orderBy(desc(chatConversations.createdAt))
        .limit(1);

      if (alreadyClaimed) {
        const messageRows = await loadConversationMessageRows(
          alreadyClaimed.id
        );
        const terminalKind = deriveTerminalDecisionKind(messageRows);
        const mustWaitlist =
          !alreadyApproved && (accessControlled || terminalKind === 'waitlist');
        if (
          mustWaitlist &&
          !hasWaitlistIntakeIdentity({ messageRows, enrichment })
        ) {
          return NextResponse.json({
            claimed: 0,
            conversationId: alreadyClaimed.id,
            alreadyClaimed: true,
            waitlistIntakeRequired: true,
          });
        }
        // JOV-8068: no terminal next-step decision yet — the interview is
        // still in progress. Ownership is already claimed; keep the session
        // cookie so the next-turn retry can resolve the handoff then.
        const handoff = terminalKind
          ? await resolveClaimHandoff({
              appUserId: userId,
              conversationId: alreadyClaimed.id,
              messageRows,
              mustWaitlist,
              ipAddress,
              userAgent,
              enrichment,
            })
          : EMPTY_CLAIM_HANDOFF;
        if (
          terminalKind &&
          !handoff.profileError &&
          !handoff.handleReservationFailed &&
          !handoff.admissionPending
        )
          await clearOnboardingSessionCookie();
        return NextResponse.json(
          {
            claimed: 0,
            conversationId: alreadyClaimed.id,
            alreadyClaimed: true,
            ...claimHandoffPayload(handoff, terminalKind),
          },
          { status: handoff.profileError ? 409 : 200 }
        );
      }

      // Nothing to claim — clear the cookie so future visits start fresh.
      await clearOnboardingSessionCookie();
      return await claimForReturningArtist(returningArtist);
    }

    const [primary, ...others] = candidates;
    const otherIds = others.map(o => o.id);

    try {
      const messageRows = await loadConversationMessageRows(primary.id);
      const terminalKind = deriveTerminalDecisionKind(messageRows);
      const mustWaitlist =
        !alreadyApproved && (accessControlled || terminalKind === 'waitlist');

      // Do not consume the anonymous transcript until a public artist identity exists (JOV-5001).
      if (
        mustWaitlist &&
        !hasWaitlistIntakeIdentity({ messageRows, enrichment })
      ) {
        return NextResponse.json({
          claimed: 0,
          waitlistIntakeRequired: true,
        });
      }

      // CAS ownership linearization point (`userId IS NULL`); same-user retries recover above.
      const claimedPrimary = await db
        .update(chatConversations)
        .set({ userId, updatedAt: new Date() })
        .where(
          and(
            eq(chatConversations.id, primary.id),
            eq(chatConversations.sessionId, sessionId),
            isNull(chatConversations.userId)
          )
        )
        .returning({ id: chatConversations.id });

      if (claimedPrimary.length === 0) {
        const [ownedByCurrentUser] = await db
          .select({ id: chatConversations.id })
          .from(chatConversations)
          .where(
            and(
              eq(chatConversations.id, primary.id),
              eq(chatConversations.userId, userId)
            )
          )
          .limit(1);
        if (!ownedByCurrentUser) {
          return NextResponse.json(
            {
              error: 'Session already claimed',
              errorCode: 'SESSION_ALREADY_CLAIMED',
            },
            { status: 409 }
          );
        }

        if (
          mustWaitlist &&
          !hasWaitlistIntakeIdentity({ messageRows, enrichment })
        ) {
          return NextResponse.json({
            claimed: 0,
            conversationId: primary.id,
            alreadyClaimed: true,
            waitlistIntakeRequired: true,
          });
        }

        const handoff = terminalKind
          ? await resolveClaimHandoff({
              appUserId: userId,
              conversationId: primary.id,
              messageRows,
              mustWaitlist,
              ipAddress,
              userAgent,
              enrichment,
            })
          : EMPTY_CLAIM_HANDOFF;
        if (terminalKind && !handoff.profileError && !handoff.admissionPending)
          await clearOnboardingSessionCookie();
        return NextResponse.json(
          {
            claimed: 0,
            conversationId: primary.id,
            alreadyClaimed: true,
            ...claimHandoffPayload(handoff, terminalKind),
          },
          { status: handoff.profileError ? 409 : 200 }
        );
      }

      // JOV-8068: claiming transcript ownership is not onboarding
      // completion. Without a terminal next-step decision the handoff is
      // deferred — the conversation stays on /start, keeps its session
      // cookie, and retries after the next turn.
      const handoff = terminalKind
        ? await resolveClaimHandoff({
            appUserId: userId,
            conversationId: primary.id,
            messageRows,
            mustWaitlist,
            ipAddress,
            userAgent,
            enrichment,
          })
        : EMPTY_CLAIM_HANDOFF;

      // Controlled-access visitors stop at the durable waitlist receipt. Only
      // instant-access decisions may materialize a claimed/public profile and
      // proceed to checkout.

      // Audit row records the claim event. Failure here is acceptable —
      // primary is already claimed, audit gap is a forensic loss but not a
      // user-visible failure.
      await db.insert(chatAuditLog).values({
        userId,
        creatorProfileId: null,
        conversationId: primary.id,
        action: 'claim_anonymous_conversation',
        field: 'user_id',
        previousValue: null,
        newValue: userId,
        metadata: {
          sessionId,
          claimedConversationCount: candidates.length,
          discardedConversationIds: otherIds,
        },
        ipAddress,
        userAgent,
      });

      // Detach superseded siblings. Same CAS-style WHERE (still unclaimed
      // with this sessionId) so we never overwrite a row that a concurrent
      // claim already touched.
      if (otherIds.length > 0) {
        await db
          .update(chatConversations)
          .set({
            userId,
            sessionId: null,
            title: '(superseded — claimed alongside another transcript)',
            updatedAt: new Date(),
          })
          .where(
            and(
              inArray(chatConversations.id, otherIds),
              eq(chatConversations.sessionId, sessionId),
              isNull(chatConversations.userId)
            )
          );
      }

      if (
        terminalKind &&
        !handoff.profileError &&
        !handoff.handleReservationFailed &&
        !handoff.admissionPending
      )
        await clearOnboardingSessionCookie();

      return NextResponse.json(
        {
          claimed: candidates.length,
          conversationId: primary.id,
          ...claimHandoffPayload(handoff, terminalKind),
        },
        { status: handoff.profileError ? 409 : 200 }
      );
    } catch (error) {
      if (isOnboardingOwnershipError(error)) {
        logger.warn('[onboarding/claim] ownership gate rejected claim', {
          errorCode: error.errorCode,
          sessionId: `${sessionId.slice(0, 8)}…`,
        });
        return NextResponse.json(
          { error: error.message, errorCode: error.errorCode },
          { status: error.status }
        );
      }

      const message = error instanceof Error ? error.message.toLowerCase() : '';
      if (
        message.includes('idx_chat_conversations_session_id_claimed_unique') ||
        (message.includes('unique') &&
          !message.includes('creator_profiles') &&
          !message.includes('waitlist'))
      ) {
        logger.warn(
          '[onboarding/claim] session already claimed onto a different user',
          { sessionId: `${sessionId.slice(0, 8)}…` }
        );
        return NextResponse.json(
          {
            error: 'Session already claimed',
            errorCode: 'SESSION_ALREADY_CLAIMED',
          },
          { status: 409 }
        );
      }
      throw error;
    }
  } catch (error) {
    if (error instanceof SpotifyProfileIdentityConflictError) {
      return NextResponse.json(
        { error: error.message, errorCode: error.errorCode },
        { status: error.status }
      );
    }
    if (error instanceof WaitlistPersistenceError) {
      logger.error(
        '[onboarding/claim] waitlist persistence failed',
        error.cause
      );
      await captureError(
        'Onboarding waitlist persistence failed',
        error.cause,
        {
          route: '/api/onboarding/claim',
          method: 'POST',
        }
      );
      return NextResponse.json(
        {
          error: 'Waitlist request could not be saved',
          errorCode: 'WAITLIST_SAVE_FAILED',
        },
        { status: 500 }
      );
    }
    logger.error('[onboarding/claim] failed', error);
    await captureError('Onboarding claim endpoint failed', error, {
      route: '/api/onboarding/claim',
      method: 'POST',
    });
    return NextResponse.json(
      { error: 'Internal error', errorCode: 'INTERNAL_ERROR' },
      { status: 500 }
    );
  }
}

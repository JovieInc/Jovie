import { del } from '@vercel/blob';
import { and, sql as drizzleSql, eq, inArray } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { deleteAgentDraftsByIds } from '@/lib/agent-acquisition/draft-purge.server';
import { getCachedAuth } from '@/lib/auth/cached';
import { withDbSession, withDbSessionTx } from '@/lib/auth/session';
import { unlinkDeletedAccountBilling } from '@/lib/billing/deleted-account-billing.server';
import { invalidateProfileCache } from '@/lib/cache/profile';
import { forgetSupportRecords } from '@/lib/customer-voice/forget.server';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { feedbackItems } from '@/lib/db/schema/feedback';
import { iosPushDevices } from '@/lib/db/schema/ios-push-devices';
import { preSaveTokens } from '@/lib/db/schema/pre-save';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { emailSuppressions } from '@/lib/db/schema/suppression';
import { captureError } from '@/lib/error-tracking';
import {
  FOUNDER_REVIEW_SOURCE,
  FOUNDER_REVIEW_UPLOAD_LEASE_SOURCE,
  StoredFounderReviewContextSchema,
  StoredFounderReviewUploadLeaseSchema,
} from '@/lib/founder-review/contract';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import { parseJsonBody } from '@/lib/http/parse-json';
import { invalidateHandleCache } from '@/lib/onboarding/handle-availability-cache';
import {
  checkAccountDeleteRateLimit,
  createRateLimitHeaders,
} from '@/lib/rate-limit';
import {
  cancelCustomerSubscriptionsNow,
  cancelSubscriptionNow,
} from '@/lib/stripe/subscription-cancel';

import { eraseBetterAuthIdentity, eraseChatHistory } from './erasure';

export const runtime = 'nodejs';

interface DeleteAccountBody {
  confirmation: string;
}

function founderReviewBlobUrls(rows: ReadonlyArray<{ context: unknown }>) {
  return Array.from(
    new Set(
      rows.flatMap(row => {
        const review = StoredFounderReviewContextSchema.safeParse(row.context);
        if (review.success && review.data.recording.media) {
          return [review.data.recording.media.blobUrl];
        }
        const lease = StoredFounderReviewUploadLeaseSchema.safeParse(
          row.context
        );
        return lease.success ? [lease.data.blob.url] : [];
      })
    )
  );
}

/**
 * End Stripe billing for a deleting account. Returns true once nothing bills
 * (or nothing was linked). When Stripe is down the deletion still goes ahead
 * ("degrade, not die"): the caller keeps the Stripe ids on the fenced row, so
 * the daily stale-customer sweep (lib/billing/reconciliation/stale-customers)
 * retries the cancel and alerts, and billing writes never re-grant a deleted
 * row (updateUserBillingStatus). Nulling the ids before Stripe confirmed left
 * a deleted user billed with nothing able to find it (billing-lifecycle
 * TLA-ts model).
 */
async function endBillingForDeletedAccount(user: {
  readonly id: string;
  readonly stripeCustomerId?: string | null;
  readonly stripeSubscriptionId?: string | null;
}): Promise<boolean> {
  try {
    if (user.stripeCustomerId) {
      await cancelCustomerSubscriptionsNow(
        user.stripeCustomerId,
        'account-deleted'
      );
    } else if (user.stripeSubscriptionId) {
      await cancelSubscriptionNow(user.stripeSubscriptionId, 'account-deleted');
    }
    return true;
  } catch (error) {
    await captureError(
      'Account deletion could not cancel Stripe billing; the stale-customer sweep retries',
      error,
      { route: '/api/account/delete', userId: user.id }
    );
    return false;
  }
}

async function deleteFounderReviewBlobs(
  rows: ReadonlyArray<{ context: unknown }>
) {
  const urls = founderReviewBlobUrls(rows);
  if (urls.length > 0) await del(urls);
}

/**
 * POST /api/account/delete
 *
 * GDPR Article 17 - Right to erasure (right to be forgotten).
 * Allows users to delete their own account and all associated data.
 *
 * Requires confirmation text "DELETE" in the request body.
 *
 * Deletion is idempotent: a prior partial failure can be retried safely.
 * `users.deletedAt` is written first as an erasure fence so a pre-issued
 * private-upload callback cannot create new retained data during deletion.
 * The remaining steps are retry-safe when a partial failure follows the fence.
 * `users.better_auth_user_id` survives the fence (only `users.email` and
 * display fields are nulled), so it is captured at lookup and drives the
 * Better Auth identity erasure on every attempt.
 *
 * RLS contract: existence checks run in `withDbSession` (read-only). The
 * destructive delete chain runs inside `withDbSessionTx` so `app.clerk_user_id`
 * is set on the same connection as every DELETE/UPDATE. All cross-table deletes
 * must filter by the resolved `user.id` — never rely on RLS alone.
 *
 * Billing: after the fence, every live Stripe subscription of the customer is
 * cancelled (keyed, immediate, no refund) and only then are the Stripe ids
 * unlinked; see endBillingForDeletedAccount.
 *
 * Erasure chain: public user fields + ban fence, creator profiles (cascading
 * photos/attributes/claims), pre-save tokens, iOS push devices, feedback
 * (and the searchable copy of support mail in the company brain),
 * email suppressions, chat history (conversations cascade turns/messages/
 * insights; audit rows deleted by user id), and the connected Better Auth
 * identity (sessions/accounts/passkeys/OAuth grants cascade; pending
 * verifications removed by identifier).
 */
export async function POST(request: Request) {
  const { userId: clerkUserId } = await getCachedAuth({ session: 'fresh' });
  if (!clerkUserId) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  // Rate limiting - prevent abuse of destructive endpoint
  const rateLimitResult = await checkAccountDeleteRateLimit(clerkUserId);
  if (!rateLimitResult.success) {
    return NextResponse.json(
      { error: rateLimitResult.reason ?? 'Rate limit exceeded' },
      {
        status: 429,
        headers: {
          ...NO_STORE_HEADERS,
          ...createRateLimitHeaders(rateLimitResult),
        },
      }
    );
  }

  const parsed = await parseJsonBody<DeleteAccountBody>(request, {
    route: 'POST /api/account/delete',
    headers: NO_STORE_HEADERS,
  });

  if (!parsed.ok) return parsed.response;

  const { confirmation } = parsed.data;

  if (confirmation !== 'DELETE') {
    return NextResponse.json(
      { error: 'Please type DELETE to confirm account deletion' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const lookup = await withDbSession(
      async sessionClerkUserId => {
        const [row] = await db
          .select({
            id: users.id,
            deletedAt: users.deletedAt,
            betterAuthUserId: users.betterAuthUserId,
            stripeCustomerId: users.stripeCustomerId,
            stripeSubscriptionId: users.stripeSubscriptionId,
          })
          .from(users)
          .where(eq(users.id, sessionClerkUserId))
          .limit(1);
        return row ?? null;
      },
      { clerkUserId }
    );
    const user = lookup;

    if (!user) {
      return NextResponse.json(
        { error: 'User not found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const now = new Date();

    if (!user.deletedAt) {
      await withDbSessionTx(
        async tx => {
          await tx
            .update(users)
            .set({
              name: null,
              email: null,
              waitlistEntryId: null,
              deletedAt: now,
              userStatus: 'banned',
              updatedAt: now,
            })
            .where(eq(users.id, user.id));
        },
        { clerkUserId }
      );
    }

    // Also runs on a retried deletion, so a cancel that failed earlier is
    // retried here as well as by the sweep.
    const hasBilling = Boolean(
      user.stripeCustomerId || user.stripeSubscriptionId
    );
    if (hasBilling && (await endBillingForDeletedAccount(user))) {
      await withDbSessionTx(tx => unlinkDeletedAccountBilling(user.id, tx), {
        clerkUserId,
      });
    }

    const founderReviewRows = await db
      .select({ context: feedbackItems.context })
      .from(feedbackItems)
      .where(
        and(
          eq(feedbackItems.userId, user.id),
          inArray(feedbackItems.source, [
            FOUNDER_REVIEW_SOURCE,
            FOUNDER_REVIEW_UPLOAD_LEASE_SOURCE,
          ])
        )
      );

    await deleteFounderReviewBlobs(founderReviewRows);

    // Agent connector drafts hold no user id; the link is the draft id on the
    // claimed profile. The drafts table is unreachable inside an RLS session,
    // so ids are read in-session and deleted with plain db BEFORE the profiles
    // go (a retry after partial failure still finds the profiles).
    const draftIdRows = await withDbSession(
      async () =>
        db
          .select({
            draftId: drizzleSql<
              string | null
            >`${creatorProfiles.settings}->'agentAcquisition'->>'draft_id'`,
          })
          .from(creatorProfiles)
          .where(eq(creatorProfiles.userId, user.id)),
      { clerkUserId }
    );
    await deleteAgentDraftsByIds(
      draftIdRows.flatMap(row => (row.draftId ? [row.draftId] : []))
    );

    const { profiles, deletedFeedback } = await withDbSessionTx(
      async tx => {
        const profileRows = await tx
          .select({ usernameNormalized: creatorProfiles.usernameNormalized })
          .from(creatorProfiles)
          .where(eq(creatorProfiles.userId, user.id));

        // The account is already fenced; these retry-safe deletes remove data.
        await tx
          .delete(creatorProfiles)
          .where(eq(creatorProfiles.userId, user.id));
        await tx.delete(preSaveTokens).where(eq(preSaveTokens.userId, user.id));
        await tx
          .delete(iosPushDevices)
          .where(eq(iosPushDevices.userId, user.id));
        const deletedFeedback = await tx
          .delete(feedbackItems)
          .where(eq(feedbackItems.userId, user.id))
          .returning({ id: feedbackItems.id, source: feedbackItems.source });
        await tx
          .delete(emailSuppressions)
          .where(eq(emailSuppressions.createdBy, user.id));

        // Chat erasure: conversations cascade turns/messages/insights; the
        // audit log keeps profile-edit values behind a set-null conversation
        // reference, so it is deleted by user id in the same chain.
        await eraseChatHistory(tx, user.id);

        // Better Auth identity erasure. `betterAuthUserId` comes from the
        // pre-fence lookup (the fence nulls users.email but keeps the link),
        // so retries re-resolve the same identity row.
        if (user.betterAuthUserId) {
          await eraseBetterAuthIdentity(tx, user.betterAuthUserId);
        }

        return { profiles: profileRows, deletedFeedback };
      },
      { clerkUserId }
    );

    // After the commit, so a rolled-back deletion never erases a kept record.
    await forgetSupportRecords(deletedFeedback);

    // Catch an upload whose token was issued before deletion and whose callback
    // raced the first snapshot. The callback also rechecks the active-user
    // fence after inserting, so uploads that land after this sweep self-delete.
    const lateFounderReviewRows = await db
      .select({ context: feedbackItems.context })
      .from(feedbackItems)
      .where(
        and(
          eq(feedbackItems.userId, user.id),
          inArray(feedbackItems.source, [
            FOUNDER_REVIEW_SOURCE,
            FOUNDER_REVIEW_UPLOAD_LEASE_SOURCE,
          ])
        )
      );
    await deleteFounderReviewBlobs(lateFounderReviewRows);
    if (lateFounderReviewRows.length > 0) {
      await db
        .delete(feedbackItems)
        .where(
          and(
            eq(feedbackItems.userId, user.id),
            inArray(feedbackItems.source, [
              FOUNDER_REVIEW_SOURCE,
              FOUNDER_REVIEW_UPLOAD_LEASE_SOURCE,
            ])
          )
        );
    }

    // Invalidate handle availability cache so deleted usernames become available
    for (const profile of profiles) {
      if (profile.usernameNormalized) {
        await invalidateHandleCache(profile.usernameNormalized);
        await invalidateProfileCache(profile.usernameNormalized);
      }
    }

    return NextResponse.json(
      { success: true },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    await captureError('Failed to delete user account', err, {
      route: '/api/account/delete',
    });
    return NextResponse.json(
      { error: 'Failed to delete account' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

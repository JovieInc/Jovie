import 'server-only';

import { sql as drizzleSql, eq } from 'drizzle-orm';
import { invalidateProxyUserStateCache } from '@/lib/auth/proxy-state';
import { ensurePriceLockForUserSafely } from '@/lib/billing/price-lock.server';
import {
  buildProductionWaitlistCanaryMarker,
  hasProductionWaitlistCanaryNamespace,
  isExactProductionWaitlistCanaryEmail,
} from '@/lib/canaries/production-waitlist';
import { type DbOrTransaction } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { waitlistEntries } from '@/lib/db/schema/waitlist';
import { withSerializableRetry } from '@/lib/db/serializable-retry';
import { env } from '@/lib/env';
import { captureWarning } from '@/lib/error-tracking';
import { withSystemIngestionSession } from '@/lib/ingestion/session';
import { notifySlackWaitlist } from '@/lib/notifications/providers/slack';
import { normalizeEmail } from '@/lib/utils/email';
import { logger } from '@/lib/utils/logger';
import type { WaitlistRequestPayload } from '@/lib/validation/schemas';
import { holdStaleGoldenPathAdmission } from '@/lib/waitlist/admission-evidence.server';
import type { AdmissionScore } from '@/lib/waitlist/admission-score';
import {
  approveWaitlistEntryInTx,
  finalizeWaitlistApproval,
  saveReturningAdmissionInTx,
  type WaitlistApprovalResult,
} from '@/lib/waitlist/approval';
import { insertWaitlistAuditLog } from '@/lib/waitlist/audit';
import { takeDailyPlace } from '@/lib/waitlist/daily-place';
import { enqueueWaitlistEmailJob } from '@/lib/waitlist/email-jobs';
import { buildEntryValues } from '@/lib/waitlist/entry-values';
import type { GoldenPathAdmissionDecision } from '@/lib/waitlist/golden-path-admission';
import { readReturnableHold } from '@/lib/waitlist/held-admission';
import {
  type InterviewResponses,
  scoreOnboardingInterview,
} from '@/lib/waitlist/interview-scoring';
import {
  evaluateWaitlistQualification,
  type QualificationDecision,
} from '@/lib/waitlist/qualification';
import {
  getWaitlistSettings,
  releaseAutoAcceptSlot,
} from '@/lib/waitlist/settings';
import { isUnqualifiedSignupEntry } from '@/lib/waitlist/signup-entry';
import {
  isWaitlistApprovedStatus,
  isWaitlistPendingStatus,
  type WaitlistStatus,
} from '@/lib/waitlist/state-machine';
import {
  isStatusUpgrade,
  type UserLifecycleStatus,
} from '@/lib/waitlist/status-precedence';
import { recordWaitlistJoin } from './acquisition-stages';

const WAITLIST_LOCK_PREFIX = 'waitlist:';

export type WaitlistAccessOutcome =
  | 'accepted'
  | 'waitlisted_gate_on'
  | 'waitlisted_capacity_full'
  | 'already_waitlisted'
  | 'already_accepted'
  | 'save_failed';

export interface WaitlistAccessRequestInput {
  /** App `users.id` UUID returned by `getCachedAuth()`. */
  readonly appUserId: string;
  readonly email: string;
  readonly emailRaw?: string;
  readonly fullName: string;
  readonly data: WaitlistRequestPayload;
  readonly source?: string;
  /**
   * Free-text answers from the qualifying onboarding interview. When
   * provided, they are scored deterministically; admission still requires
   * the server-derived golden-path decision and an atomic capacity slot.
   */
  readonly interviewResponses?: InterviewResponses;
  /**
   * Server-derived golden-path decision (identity resolved, not high-profile,
   * golden path green). Capacity is reserved here, in the transaction.
   */
  readonly goldenPathAdmission?: GoldenPathAdmissionDecision;
  /** Throw `AdmissionUndecidedError`, saving nothing, if evidence is missing. */
  readonly deferWhenUndecided?: boolean;
  /** Ranking score and its inputs, stored on the entry for every decision. */
  readonly admissionScore?: AdmissionScore;
  /** Our own verified account: admitted without using one of today's places. */
  readonly isOwnAccount?: boolean;
  /** Validated by the authenticated intake route for the exact canary email. */
  readonly syntheticRunId?: string;
  /** Consented acquisition journey id (cookie) for loop attribution. */
  readonly acquisitionId?: string | null;
}

export interface WaitlistAccessRequestResult {
  readonly entryId: string;
  readonly status: WaitlistStatus;
  readonly outcome: WaitlistAccessOutcome;
}

/**
 * Every admission reads and writes the one row that counts today's places, so
 * artists arriving together conflict and only one commits per round. The
 * default three tries turned the rest away with an error.
 */
const ADMISSION_ATTEMPTS = 7;

async function lockWaitlistEmail(
  tx: DbOrTransaction,
  normalizedEmail: string
): Promise<void> {
  const lockKey = WAITLIST_LOCK_PREFIX + normalizedEmail;
  await tx.execute(
    drizzleSql`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`
  );
}

async function findLatestEntryByEmail(
  tx: DbOrTransaction,
  normalizedEmail: string
) {
  const [entry] = await tx
    .select({
      id: waitlistEntries.id,
      status: waitlistEntries.status,
      source: waitlistEntries.source,
      waitlistedAt: waitlistEntries.waitlistedAt,
    })
    .from(waitlistEntries)
    .where(
      drizzleSql`${waitlistEntries.emailNormalized} = ${normalizedEmail} OR lower(${waitlistEntries.email}) = ${normalizedEmail}`
    )
    .orderBy(
      drizzleSql`${waitlistEntries.canonical} DESC, ${waitlistEntries.createdAt} DESC`
    )
    .limit(1);

  return entry ?? null;
}

interface UpsertUserStatusResult {
  /** Status the user had before this write (null if user did not exist). */
  readonly previousStatus: string | null;
  /** Status the user has after this write. */
  readonly newStatus: string;
  /** True if the user existed before this call. */
  readonly existed: boolean;
}

async function upsertUserStatus(params: {
  readonly tx: DbOrTransaction;
  readonly appUserId: string;
  readonly emailRaw: string;
  readonly entryId: string;
  readonly nextStatus: UserLifecycleStatus;
}): Promise<UpsertUserStatusResult> {
  const { tx, appUserId, emailRaw, entryId, nextStatus } = params;
  const email = normalizeEmail(emailRaw);
  const [existing] = await tx
    .select({ id: users.id, userStatus: users.userStatus })
    .from(users)
    .where(eq(users.id, appUserId))
    .limit(1);

  if (!existing) {
    // Better Auth provisions the app user before this authenticated write.
    // Never recreate it from the session identifier: `getCachedAuth().userId`
    // is already `users.id`, and treating it as a legacy Clerk id can collide
    // on the unique email and roll the entire waitlist transaction back.
    throw new Error('Authenticated app user is missing');
  }

  // Use the canonical status-precedence rule: never downgrade a
  // higher-ranked status to a lower-ranked one, regardless of which
  // direction we're nominally trying to move. This keeps `active`,
  // `onboarding_incomplete`, `profile_claimed`, `suspended`, and `banned`
  // safe from being reset by a re-submitted waitlist request.
  const upgrade = isStatusUpgrade(existing.userStatus, nextStatus);
  const finalStatus = upgrade ? nextStatus : existing.userStatus;

  await tx
    .update(users)
    .set({
      email,
      userStatus: finalStatus,
      waitlistEntryId: entryId,
      updatedAt: new Date(),
    })
    .where(eq(users.id, existing.id));

  return {
    previousStatus: existing.userStatus,
    newStatus: finalStatus,
    existed: true,
  };
}

async function tryApproveEntry(
  tx: DbOrTransaction,
  entryId: string,
  targetStatus: 'approved' | 'invited',
  reason: string
): Promise<WaitlistApprovalResult | null> {
  const approvalResult = await approveWaitlistEntryInTx(tx, entryId, {
    targetStatus,
    actorType: 'system',
    reason,
  });
  if (approvalResult.outcome !== 'approved') return null;
  return approvalResult;
}

async function decideAccess(params: {
  readonly confirmedHandle?: boolean;
  readonly tx: DbOrTransaction;
  readonly entryId: string;
  readonly appUserId: string;
  readonly emailRaw: string;
  readonly email: string;
  readonly data: WaitlistRequestPayload;
  readonly interviewResponses?: InterviewResponses;
  readonly goldenPathAdmission?: GoldenPathAdmissionDecision;
  readonly isOwnAccount?: boolean;
}): Promise<{
  readonly outcome: WaitlistAccessOutcome;
  readonly approval: WaitlistApprovalResult | null;
  readonly statusChange: UpsertUserStatusResult;
  readonly qualification: QualificationDecision;
}> {
  const statusChange = await upsertUserStatus({
    tx: params.tx,
    appUserId: params.appUserId,
    emailRaw: params.emailRaw,
    entryId: params.entryId,
    nextStatus: 'waitlist_pending',
  });

  const settings = await getWaitlistSettings(params.tx);
  const mode = settings.gateEnabled ? 'waitlist_enabled' : 'open_signup';
  const interview = params.interviewResponses
    ? scoreOnboardingInterview({
        payload: params.data,
        responses: params.interviewResponses,
      })
    : null;
  let qualification = evaluateWaitlistQualification({
    email: params.email,
    payload: params.data,
    config: {
      confirmedHandle: params.confirmedHandle,
      mode,
      interview,
      goldenPath:
        mode === 'waitlist_enabled' ? params.goldenPathAdmission : undefined,
    },
  });

  // A gate-on admit only becomes real once the existing daily auto-accept
  // slot is reserved. Reserve after qualification says approved (so a held or
  // invalid request never consumes a slot) and refund it if approval fails.
  // Admission state only: nothing here emails or invites anyone.
  let reservedAdmissionSlot = false;
  if (mode === 'waitlist_enabled' && qualification.status === 'approved') {
    const place = await takeDailyPlace(params.tx, settings, {
      usesPlace: !params.isOwnAccount,
    });
    reservedAdmissionSlot = place.reserved;
    if (place.hold) {
      qualification = evaluateWaitlistQualification({
        email: params.email,
        payload: params.data,
        config: {
          confirmedHandle: params.confirmedHandle,
          mode,
          interview: null,
          goldenPath: { admit: false, reason: place.hold },
        },
      });
    }
  }

  if (qualification.status === 'blocked') {
    return {
      outcome: 'waitlisted_gate_on',
      approval: null,
      statusChange,
      qualification,
    };
  }

  if (qualification.status === 'waitlisted') {
    return {
      outcome: 'waitlisted_gate_on',
      approval: null,
      statusChange,
      qualification,
    };
  }

  const approval = await tryApproveEntry(
    params.tx,
    params.entryId,
    'approved',
    qualification.reasonCode
  );
  if (!approval) {
    if (reservedAdmissionSlot) await releaseAutoAcceptSlot(params.tx);
    const failedQualification: QualificationDecision = {
      ...qualification,
      status: 'waitlisted',
      reasonCode: 'waitlist_capacity_full',
      details: {
        ...qualification.details,
        approval: 'failed',
      },
    };
    return {
      outcome: 'waitlisted_capacity_full',
      approval: null,
      statusChange,
      qualification: failedQualification,
    };
  }

  return { outcome: 'accepted', approval, statusChange, qualification };
}

interface InternalTransactionResult {
  readonly entryId: string;
  readonly status: WaitlistStatus;
  readonly outcome: WaitlistAccessOutcome;
  readonly approval: WaitlistApprovalResult | null;
  readonly statusChange: UpsertUserStatusResult;
  readonly entryCreated: boolean;
}

async function handleExistingEntryResubmission(params: {
  readonly tx: DbOrTransaction;
  readonly existing: NonNullable<
    Awaited<ReturnType<typeof findLatestEntryByEmail>>
  >;
  readonly entryValues: ReturnType<typeof buildEntryValues>;
  readonly appUserId: string;
  readonly emailRaw: string;
  readonly syntheticRunId?: string;
}): Promise<InternalTransactionResult> {
  const { tx, existing, entryValues, appUserId, emailRaw, syntheticRunId } =
    params;

  if (isWaitlistApprovedStatus(existing.status)) {
    const statusChange = await upsertUserStatus({
      tx,
      appUserId,
      emailRaw,
      entryId: existing.id,
      nextStatus: 'waitlist_approved',
    });
    return {
      entryId: existing.id,
      status: existing.status,
      outcome: 'already_accepted',
      approval: null,
      statusChange,
      entryCreated: false,
    };
  }

  const nextExistingStatus =
    isWaitlistPendingStatus(existing.status) || existing.status === 'expired'
      ? 'waitlisted'
      : existing.status;

  await tx
    .update(waitlistEntries)
    .set({
      ...entryValues,
      qualificationResult: {
        status: 'waitlisted',
        reasonCode: 'already_waitlisted',
      },
      status: nextExistingStatus,
      statusReason: 'already_waitlisted',
      waitlistedAt: existing.waitlistedAt ?? new Date(),
    })
    .where(eq(waitlistEntries.id, existing.id));

  const statusChange = await upsertUserStatus({
    tx,
    appUserId,
    entryId: existing.id,
    emailRaw,
    nextStatus: 'waitlist_pending',
  });

  if (syntheticRunId) {
    await insertWaitlistAuditLog(tx, {
      waitlistEntryId: existing.id,
      fromStatus: existing.status,
      toStatus: nextExistingStatus,
      actorUserId: appUserId,
      actorType: 'user',
      reason: 'production_canary_reasserted',
      metadata: {
        syntheticCanary: buildProductionWaitlistCanaryMarker(syntheticRunId),
      },
    });
  }

  return {
    entryId: existing.id,
    status: nextExistingStatus,
    outcome: 'already_waitlisted',
    approval: null,
    statusChange,
    entryCreated: false,
  };
}

/**
 * Decide again for an artist who came back after our own checks, a full day
 * or ranking held them. Every current check applies, including capacity. Null when they are still
 * held: the original hold stays on record, so they can return again.
 */
async function admitReturningEntry(
  params: Parameters<typeof decideAccess>[0] & {
    readonly entryValues: ReturnType<typeof buildEntryValues>;
  }
): Promise<InternalTransactionResult | null> {
  const { tx, entryId, entryValues } = params;
  if (!params.goldenPathAdmission?.admit) return null;
  if (!(await readReturnableHold(tx, entryId))) return null;
  const { outcome, approval, statusChange, qualification } =
    await decideAccess(params);
  if (outcome !== 'accepted') return null;
  await saveReturningAdmissionInTx(tx, entryId, entryValues, qualification);
  return {
    entryId,
    status: 'approved',
    outcome,
    approval,
    statusChange,
    entryCreated: false,
  };
}

export async function submitWaitlistAccessRequest(
  input: WaitlistAccessRequestInput
): Promise<WaitlistAccessRequestResult> {
  const normalizedEmail = normalizeEmail(input.email);
  const emailRaw = input.emailRaw ?? input.email;
  const isExactProductionCanary = isExactProductionWaitlistCanaryEmail(
    normalizedEmail,
    env.E2E_PROD_SIGNUP_EMAIL_BASE
  );
  const suppressCanaryCommunications =
    hasProductionWaitlistCanaryNamespace(normalizedEmail);
  if (input.syntheticRunId && !isExactProductionCanary) {
    throw new Error('Synthetic run id is restricted to the exact canary email');
  }
  const syntheticCanary = input.syntheticRunId
    ? buildProductionWaitlistCanaryMarker(input.syntheticRunId)
    : null;

  // Wrap the serializable transaction with bounded retry on transient
  // 40001/40P01 conflicts. This block must be idempotent; the transaction
  // takes a per-email advisory lock as its first statement so retried
  // attempts re-serialize cleanly.
  const result = await withSerializableRetry<InternalTransactionResult>(
    async () => {
      // Downgrade a stale admit. Held identities stay held.
      const goldenPathAdmission = await holdStaleGoldenPathAdmission(
        input.goldenPathAdmission,
        { deferWhenUndecided: input.deferWhenUndecided }
      );
      return withSystemIngestionSession(
        async tx => {
          await lockWaitlistEmail(tx, normalizedEmail);

          const existing = await findLatestEntryByEmail(tx, normalizedEmail);
          const entryValues = buildEntryValues({
            data: input.data,
            email: normalizedEmail,
            fullName: input.fullName,
            source: input.source ?? 'waitlist_form',
            admissionScore: input.admissionScore,
          });

          if (existing && !isUnqualifiedSignupEntry(existing)) {
            const readmitted =
              existing.status === 'waitlisted'
                ? await admitReturningEntry({
                    tx,
                    entryId: existing.id,
                    entryValues,
                    appUserId: input.appUserId,
                    emailRaw,
                    email: normalizedEmail,
                    data: input.data,
                    confirmedHandle: input.source === 'onboarding_chat_claim',
                    interviewResponses: input.interviewResponses,
                    goldenPathAdmission,
                    isOwnAccount: input.isOwnAccount,
                  })
                : null;
            if (readmitted) return readmitted;
            return handleExistingEntryResubmission({
              tx,
              existing,
              entryValues,
              appUserId: input.appUserId,
              emailRaw,
              syntheticRunId: input.syntheticRunId,
            });
          }

          // A sign-up entry the chat has not qualified yet is this request's
          // entry: qualify it now instead of treating it as a resubmission.
          const [entry] = existing
            ? await tx
                .update(waitlistEntries)
                .set({
                  ...entryValues,
                  status: 'chat_started',
                  statusReason: 'chat_started',
                })
                .where(eq(waitlistEntries.id, existing.id))
                .returning({ id: waitlistEntries.id })
            : await tx
                .insert(waitlistEntries)
                .values({
                  ...entryValues,
                  status: 'chat_started',
                  statusReason: 'chat_started',
                  createdAt: new Date(),
                })
                .onConflictDoNothing({
                  target: waitlistEntries.emailNormalized,
                  where: drizzleSql`${waitlistEntries.canonical} = true`,
                })
                .returning({ id: waitlistEntries.id });

          if (!entry) {
            const concurrentExisting = await findLatestEntryByEmail(
              tx,
              normalizedEmail
            );
            if (concurrentExisting) {
              return handleExistingEntryResubmission({
                tx,
                existing: concurrentExisting,
                entryValues,
                appUserId: input.appUserId,
                emailRaw,
                syntheticRunId: input.syntheticRunId,
              });
            }

            throw new Error('Failed to create waitlist entry');
          }

          const decision = await decideAccess({
            tx,
            entryId: entry.id,
            appUserId: input.appUserId,
            emailRaw,
            email: normalizedEmail,
            data: input.data,
            confirmedHandle: input.source === 'onboarding_chat_claim',
            interviewResponses: input.interviewResponses,
            goldenPathAdmission,
            isOwnAccount: input.isOwnAccount,
          });

          const nextStatus = decision.qualification.status;
          const now = new Date();
          await tx
            .update(waitlistEntries)
            .set({
              status: nextStatus,
              statusReason: decision.qualification.reasonCode,
              qualificationResult: {
                qualified: decision.qualification.qualified,
                status: decision.qualification.status,
                reasonCode: decision.qualification.reasonCode,
                details: decision.qualification.details,
              },
              qualifiedAt: decision.qualification.qualified ? now : null,
              waitlistedAt: nextStatus === 'waitlisted' ? now : null,
              approvedAt: nextStatus === 'approved' ? now : undefined,
              blockedAt: nextStatus === 'blocked' ? now : null,
              updatedAt: now,
            })
            .where(eq(waitlistEntries.id, entry.id));

          await insertWaitlistAuditLog(tx, {
            waitlistEntryId: entry.id,
            fromStatus: 'chat_started',
            toStatus: nextStatus,
            actorUserId: input.appUserId,
            actorType: 'user',
            reason: decision.qualification.reasonCode,
            metadata: {
              ...decision.qualification.details,
              ...(syntheticCanary ? { syntheticCanary } : {}),
            },
          });

          // Confirmation is the waitlist receipt. A hold does not Slack or admit.
          if (nextStatus === 'waitlisted' && !suppressCanaryCommunications) {
            await enqueueWaitlistEmailJob(tx, {
              entryId: entry.id,
              type: 'waitlist_confirmation',
            });
          }

          return {
            entryId: entry.id,
            status: nextStatus,
            outcome: decision.outcome,
            approval: decision.approval,
            statusChange: decision.statusChange,
            entryCreated: true,
          };
        },
        { isolationLevel: 'serializable' }
      );
    },
    { attempts: ADMISSION_ATTEMPTS }
  );

  // True if the user's `userStatus` actually moved between previous and new
  // values inside the transaction. Idempotent re-submits where status was
  // pinned by the precedence guard return false here, so we don't bust the
  // proxy-state cache or re-fire Slack on no-op writes.
  const statusActuallyChanged =
    result.statusChange.previousStatus !== result.statusChange.newStatus;
  const admissionHeld =
    result.outcome === 'waitlisted_gate_on' ||
    result.outcome === 'waitlisted_capacity_full';

  // Finalize Redis cache invalidation outside the serializable transaction so
  // we don't extend its lock window with non-DB I/O.
  if (result.approval) {
    await finalizeWaitlistApproval(result.approval);
  } else if (result.outcome === 'already_accepted' && statusActuallyChanged) {
    // The DB already reflects approval (entry status is claimed/invited and
    // userStatus is now waitlist_approved), but the proxy-state Redis cache
    // may still be holding a stale waitlist_pending entry from a prior
    // /waitlist visit. Mirror the normal-approval invalidation so middleware
    // doesn't keep redirecting the user back to /waitlist.
    await invalidateProxyUserStateCache(input.appUserId).catch(error => {
      void captureWarning(
        '[waitlist] Failed to invalidate proxy state on already_accepted',
        undefined,
        { operation: 'waitlist/access-request' }
      );

      logger.warn(
        '[waitlist] Failed to invalidate proxy state on already_accepted',
        error
      );
    });
  }

  // Slack idempotency: only ping on a true new-state transition. Suppress for
  // outcomes where the user did not transition into a genuinely new waitlist
  // state, AND for any retried waitlist_pending write where the user already
  // existed and the status didn't change.
  const isNewSignupOutcome =
    result.outcome !== 'already_waitlisted' &&
    result.outcome !== 'already_accepted' &&
    result.outcome !== 'waitlisted_capacity_full';
  // For outcomes that count as a signup, additionally require that the row
  // is genuinely new OR the user moved into a higher-rank status. This
  // guards against an obscure case where two near-simultaneous requests for
  // a returning user with a stale entry could both produce
  // `waitlisted_gate_on` despite no real state change.
  const isStatusFreshlyAssigned =
    result.entryCreated ||
    !result.statusChange.existed ||
    statusActuallyChanged;
  if (
    !admissionHeld &&
    isNewSignupOutcome &&
    isStatusFreshlyAssigned &&
    !suppressCanaryCommunications
  ) {
    notifySlackWaitlist(input.fullName, normalizedEmail).catch(error => {
      void captureWarning('[waitlist] Slack notification failed', undefined, {
        operation: 'waitlist/access-request',
      });

      logger.warn('[waitlist] Slack notification failed', error);
    });
  }

  if (!suppressCanaryCommunications) {
    if (input.appUserId)
      await ensurePriceLockForUserSafely(input.appUserId, 'waitlist');
    if (!admissionHeld) {
      await recordWaitlistJoin({
        entryId: result.entryId,
        acquisitionId: input.acquisitionId,
        appUserId: input.appUserId,
        admitted:
          result.outcome === 'accepted' ||
          result.outcome === 'already_accepted',
      });
    }
  }

  logger.info('[waitlist] Access request processed', {
    entryId: result.entryId,
    outcome: result.outcome,
    status: result.status,
    source: input.source ?? 'waitlist_form',
  });

  return {
    entryId: result.entryId,
    status: result.status,
    outcome: result.outcome,
  };
}

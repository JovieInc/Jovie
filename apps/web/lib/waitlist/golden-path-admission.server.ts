import 'server-only';

import { and, desc, eq, inArray } from 'drizzle-orm';
import { reportAdmissionState } from '@/lib/acquisition/admission-repair.server';
import { signupAdmissionVerdict } from '@/lib/acquisition/eligibility';
import { readCachedAcquisitionEligibility } from '@/lib/acquisition/eligibility.server';
import {
  readEligibilityForSignup,
  refreshMissingEligibilityInBackground,
} from '@/lib/acquisition/eligibility-refresh.server';
import {
  isProofBlockingPublication,
  isRecordBlockingPublication,
  readClaimVerification,
} from '@/lib/claim/claim-verification';
import { type DbOrTransaction, db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { waitlistAuditLogs } from '@/lib/db/schema/waitlist';
import { captureError } from '@/lib/error-tracking';
import {
  countOpenCohortLearnings,
  MAX_OPEN_COHORT_LEARNINGS,
} from '@/lib/waitlist/cohort-learnings';
import {
  AdmissionUndecidedError,
  decideGoldenPathAdmission,
  type GoldenPathAdmissionDecision,
  type GoldenPathAdmissionReason,
  type GoldenPathVerdict,
} from '@/lib/waitlist/golden-path-admission';
import { getWaitlistSettings } from '@/lib/waitlist/settings';
import { countOpenBugReports } from '@/lib/waitlist/support-load.server';
import { decideSupportLoadCapacity } from '@/lib/waitlist/support-load-capacity';
import { readStagingSignupVerdict } from './staging-signup-verdict.server';

const THROTTLE_CACHE_MS = 60_000;
let throttleCache: {
  hold: GoldenPathAdmissionReason | null;
  expiresAt: number;
} | null = null;

/**
 * An anonymous chat turn reads the cache only: it never waits on the
 * GitHub/canary recompute, and a miss reads as "not green" while one shared
 * check starts in the background. A signed-in claim (`waitForChecks`) waits
 * for that check, because its answer is recorded. A new artist's own signup
 * needs every signup requirement green and current; the outreach-only receipts
 * (buyer eval, commerce rail) gate outbound alone (Tim, 2026-12-22).
 */
async function readVerdict(
  waitForChecks: boolean
): Promise<GoldenPathVerdict | null> {
  try {
    const staging = await readStagingSignupVerdict();
    if (staging !== undefined) return staging;
    const report = waitForChecks
      ? await readEligibilityForSignup()
      : await readCachedAcquisitionEligibility();
    if (!report) {
      if (!waitForChecks) await refreshMissingEligibilityInBackground();
      return null;
    }
    return signupAdmissionVerdict(report);
  } catch (error) {
    await captureError('Golden path verdict unreadable for admission', error, {
      route: 'lib/waitlist/golden-path-admission.server',
    });
    return null;
  }
}

/** Cohort-learnings throttle, read outside any transaction and cached briefly. */
async function readLearningsHold(
  now = Date.now()
): Promise<GoldenPathAdmissionReason | null> {
  if (throttleCache && throttleCache.expiresAt > now) return throttleCache.hold;
  const count = await countOpenCohortLearnings().catch(() => null);
  let hold: GoldenPathAdmissionReason | null = null;
  if (count === null) hold = 'hold_learnings_unavailable';
  else if (count >= MAX_OPEN_COHORT_LEARNINGS) hold = 'hold_open_learnings';
  throttleCache = { hold, expiresAt: now + THROTTLE_CACHE_MS };
  return hold;
}

/** Test seam: forget the cached throttle read. */
export function resetGoldenPathAdmissionCaches(): void {
  throttleCache = null;
}

async function readCapacityHold(): Promise<GoldenPathAdmissionReason | null> {
  try {
    const [settings, openBugReports] = await Promise.all([
      getWaitlistSettings(),
      countOpenBugReports(),
    ]);
    if (!settings.autoAcceptEnabled || settings.autoAcceptDailyLimit <= 0) {
      return 'hold_auto_accept_disabled';
    }
    // Gate harder while open bug reports pile up (Tim, 2026-11-09).
    const capacity = decideSupportLoadCapacity({
      baseDailyLimit: settings.autoAcceptDailyLimit,
      openBugReports,
    });
    if (capacity.band === 'hold') return 'hold_support_load';
    return settings.autoAcceptedToday >= capacity.dailyLimit
      ? 'hold_capacity_full'
      : null;
  } catch (error) {
    await captureError('Auto-accept capacity unreadable for admission', error, {
      route: 'lib/waitlist/golden-path-admission.server',
    });
    return 'hold_capacity_full';
  }
}

interface AdmissionReadOptions {
  readonly waitForChecks?: boolean;
  /** Our own verified account: a full day doesn't hold it. */
  readonly isOwnAccount?: boolean;
}

export interface GoldenPathTurnContext {
  /** Cached verdict; null when unreadable. */
  readonly verdict: GoldenPathVerdict | null;
  /** Why a resolved artist would be held regardless of identity; null if none. */
  readonly holdReason: GoldenPathAdmissionReason | null;
}

/**
 * Everything the chat turn and the claim path need besides the artist: the
 * cached golden-path verdict, plus non-reserving capacity and throttle reads.
 * All reads fail closed. The slot itself is reserved later, inside the waitlist
 * transaction.
 */
export async function readGoldenPathTurnContext(
  options: AdmissionReadOptions = {}
): Promise<GoldenPathTurnContext> {
  const [verdict, capacityHold, learningsHold] = await Promise.all([
    readVerdict(options.waitForChecks === true),
    readCapacityHold(),
    readLearningsHold(),
  ]);
  reportAdmissionState('capacity', capacityHold ? [capacityHold] : []);
  reportAdmissionState('learnings', learningsHold ? [learningsHold] : []);
  const dayIsFull = capacityHold === 'hold_capacity_full';
  return {
    verdict,
    holdReason:
      options.isOwnAccount && dayIsFull
        ? learningsHold
        : (capacityHold ?? learningsHold),
  };
}

/**
 * The server-side decision used at claim time. With `waitForChecks` it throws
 * `AdmissionUndecidedError` when the signup checks gave no answer, so a slow or
 * broken check is never recorded as a hold.
 */
export async function decideGoldenPathAdmissionForArtist(
  input: {
    readonly spotifyArtistId: string | null;
    readonly reach: number | null;
  },
  options: AdmissionReadOptions = {}
): Promise<GoldenPathAdmissionDecision> {
  const identity = decideGoldenPathAdmission({
    ...input,
    goldenPathVerdict: 'ELIGIBLE',
  });
  if (!identity.admit) return identity;
  const context = await readGoldenPathTurnContext(options);
  if (
    options.waitForChecks &&
    (context.verdict === null || context.verdict === 'UNKNOWN')
  ) {
    throw new AdmissionUndecidedError();
  }
  const decision = decideGoldenPathAdmission({
    ...input,
    goldenPathVerdict: context.verdict,
  });
  if (decision.admit && context.holdReason) {
    return { admit: false, reason: context.holdReason };
  }
  return decision;
}

/**
 * True while this user's page must stay private until ownership is proven.
 * Fail closed: a self-picked artist identity needs proof unless an operator
 * already vouched for it. Two things count as operator proof: the operator
 * verified the claim (the durable proof-only record on the profile), or an
 * admin approved the waitlist entry. Every other route (golden path, the
 * auto-accept drain, invite redemption, interview or open-signup admission)
 * needs proof, including reasons added later.
 */
export async function requiresProofBeforePublic(
  appUserId: string,
  reader: DbOrTransaction = db
): Promise<boolean> {
  const profiles = await reader
    .select({ settings: creatorProfiles.settings })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.userId, appUserId))
    .orderBy(desc(creatorProfiles.createdAt));
  const records = profiles
    .map(profile => readClaimVerification(profile.settings))
    .filter(record => record?.proofOnly === true);
  if (records.length > 0) {
    return records.some(record => isRecordBlockingPublication(record));
  }

  const [adminApproval] = await reader
    .select({ id: waitlistAuditLogs.id })
    .from(users)
    .innerJoin(
      waitlistAuditLogs,
      eq(waitlistAuditLogs.waitlistEntryId, users.waitlistEntryId)
    )
    .where(
      and(
        eq(users.id, appUserId),
        eq(waitlistAuditLogs.actorType, 'admin'),
        inArray(waitlistAuditLogs.toStatus, ['approved', 'invited'])
      )
    )
    .limit(1);
  return !adminApproval;
}

/** True while the active profile (or any profile when omitted) is private awaiting proof. */
export async function hasProofPendingProfile(
  appUserId: string,
  profileId?: string | null
): Promise<boolean> {
  const rows = await db
    .select({ settings: creatorProfiles.settings })
    .from(creatorProfiles)
    .where(
      profileId
        ? and(
            eq(creatorProfiles.userId, appUserId),
            eq(creatorProfiles.id, profileId)
          )
        : eq(creatorProfiles.userId, appUserId)
    );
  return rows.some(row => isProofBlockingPublication(row.settings));
}

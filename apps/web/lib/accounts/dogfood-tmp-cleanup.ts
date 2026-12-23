import {
  and,
  sql as drizzleSql,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  notExists,
  type SQL,
} from 'drizzle-orm';
import { readClaimVerification } from '@/lib/claim/claim-verification';
import type { TransactionType } from '@/lib/db/client/types';
import { agentVisibilityDrafts } from '@/lib/db/schema/agent-drafts';
import { users } from '@/lib/db/schema/auth';
import { baUsers } from '@/lib/db/schema/better-auth';
import { feedbackItems } from '@/lib/db/schema/feedback';
import { iosPushDevices } from '@/lib/db/schema/ios-push-devices';
import { preSaveTokens } from '@/lib/db/schema/pre-save';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { emailSuppressions } from '@/lib/db/schema/suppression';
import { testAccountLeases } from '@/lib/db/schema/test-account-leases';
import {
  FOUNDER_REVIEW_SOURCE,
  FOUNDER_REVIEW_UPLOAD_LEASE_SOURCE,
} from '@/lib/founder-review/contract';
import { ORDINARY_RUN_PUBLICATION_OWNER } from '@/lib/profile/ordinary-run-publication';
import { PRODCERT_NEW_USER_EMAIL_PATTERN } from '@/lib/synthetic/prodcert-identities';
import {
  DOGFOOD_ACCOUNT_EMAIL_TAG,
  FOUNDER_EMAIL_DOMAIN,
  FOUNDER_EMAIL_LOCAL_PART,
} from '@/lib/utils/email';
import {
  EPHEMERAL_DOGFOOD_MAX_AGE_DAYS,
  isExpiredEphemeralDogfoodAccount,
} from './dogfood-account';

/**
 * Removes ephemeral founder dogfood accounts (`+dogfood-tmp-<id>`) older than
 * EPHEMERAL_DOGFOOD_MAX_AGE_DAYS, the same way `/api/account/delete` erases an
 * account: the app user is fenced (PII nulled, deleted_at set, banned) and its
 * profiles, pre-save tokens, push devices, feedback, suppressions it created
 * and agent drafts are deleted; the Better Auth identity is deleted too, which
 * cascades its sessions and linked accounts.
 *
 * Closed by default. A row is touched only when ALL hold, re-checked in the
 * write itself: internal-marked (`account_class` set), not already deleted,
 * created before the cutoff, email on the exact tmp dogfood pattern (SQL
 * prefilter, then the JS classifier). Accounts with a Stripe subscription or
 * founder-review uploads (blob storage) are skipped and reported, never
 * touched. Long-lived `+dogfood` / `+dogfood-<name>` accounts never match.
 * Dry run unless `apply: true`.
 *
 * Family `leased` (Tim, 2026-11-28) is the one the schedule applies: agent
 * test accounts made through the lease service (`test-account-lease.ts`).
 * On top of the guards above, the account must have an open lease for its
 * exact address that has expired (or that its owner released), and it must
 * have been created after that lease, so a lease can never reach an account
 * that existed before it. Removed accounts close their lease (`removed`);
 * expired leases that never got an account close as `unused`. The older
 * families only sweep accounts that no lease covers.
 *
 * A leased account that was admitted leaves a "Verify artist claim" card in
 * the Ovie inbox, and nobody can decide that card once its profile is gone.
 * So the card is closed first, outside the delete transaction. An account
 * whose card could not be closed is skipped, reported and tried again on the
 * next run.
 */

export interface DogfoodTmpCleanupDb {
  /** Runs inside one system-actor (forced-RLS aware) transaction. */
  atomic<T>(fn: (tx: TransactionType) => Promise<T>): Promise<T>;
}

/** One leased test account's artist claim, whose review card must close. */
export interface LeasedClaimCard {
  readonly profileId: string;
  readonly reopenCount: number;
}

export interface DogfoodTmpCleanupReport {
  readonly mode: 'dry-run' | 'apply';
  readonly cutoff: string;
  readonly candidates: number;
  readonly matched: number;
  readonly skippedNotEphemeral: number;
  readonly skippedBilling: number;
  readonly skippedUploads: number;
  /** Leased accounts kept because their claim card did not close. */
  readonly skippedOpenClaimCard?: number;
  readonly removed: number;
  /** Redacted: the tmp id only, never the base local part or domain. */
  readonly sample: readonly string[];
  /** Leases closed by this run (family `leased`, apply only). */
  readonly leasesClosed?: number;
  /**
   * Read-only inventory (`inventory: true`): every matched account with its
   * redacted id, creation date and the rule that identified it. Never
   * written anywhere but the response and the run log.
   */
  readonly inventory?: readonly {
    readonly ref: string;
    readonly createdAt: string;
    readonly rule: string;
  }[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
const TMP_PREFIX = `${FOUNDER_EMAIL_LOCAL_PART}+${DOGFOOD_ACCOUNT_EMAIL_TAG}-tmp-`;
// No `_` or `%` in the fixed parts, so LIKE treats them literally.
const TMP_EMAIL_LIKE = `${TMP_PREFIX}%@${FOUNDER_EMAIL_DOMAIN}`;

function tmpId(email: string): string {
  return email.slice(TMP_PREFIX.length, email.lastIndexOf('@'));
}

/**
 * Per-run production certification users
 * (`browse-ready+synthetic-prodcert-<run>@jov.ie`): every release signs one
 * up through the real email-code flow, and nothing used to remove them.
 * They are only needed for the run that made them, so two days is generous.
 * The fixed canaries (returning, claim, chat-health, admin) never match the
 * per-run pattern, so they are never touched.
 */
const PRODCERT_RUN_PREFIX = 'browse-ready+synthetic-prodcert-';
const PRODCERT_RUN_LIKE = `${PRODCERT_RUN_PREFIX}%@jov.ie`;
export const PRODCERT_RUN_MAX_AGE_DAYS = 2;

export type TestAccountCleanupFamily =
  | 'dogfood-tmp'
  | 'prodcert-run'
  | 'leased';

export const TEST_ACCOUNT_CLEANUP_FAMILIES: readonly TestAccountCleanupFamily[] =
  ['dogfood-tmp', 'prodcert-run', 'leased'];

interface FamilyRules {
  readonly like: string;
  readonly maxAgeDays: number;
  readonly isExpired: (email: string, createdAt: Date, now: Date) => boolean;
  readonly redact: (email: string) => string;
  /** How the family identifies a test account, in plain words, for the inventory. */
  readonly rule: string;
  /** Extra SQL guard on `users`, re-asserted in the fencing write. */
  readonly extraGuard?: (now: Date) => SQL;
}

// Qualified explicitly: inside a subquery on test_account_leases an
// unqualified `email` / `created_at` would bind to the lease row.
const USERS_EMAIL = drizzleSql.raw('"users"."email"');
const USERS_CREATED_AT = drizzleSql.raw('"users"."created_at"');
// And the other way round: inside a subquery on users, an unqualified
// `email` would bind to the user row.
const LEASES_EMAIL = drizzleSql.raw('"test_account_leases"."email"');

/** An open lease covers this exact address. */
function openLeaseFor() {
  return drizzleSql`select 1 from ${testAccountLeases}
    where ${testAccountLeases.email} = lower(${USERS_EMAIL})
      and ${testAccountLeases.closedAt} is null`;
}

/** The address has an open, expired lease that predates the account. */
function expiredLeaseGuard(now: Date): SQL {
  return drizzleSql`exists (${openLeaseFor()}
      and ${testAccountLeases.expiresAt} <= ${now}
      and ${USERS_CREATED_AT} >= ${testAccountLeases.createdAt})`;
}

/** No open lease: the legacy families never touch a leased account. */
function unleasedGuard(): SQL {
  return drizzleSql`not exists (${openLeaseFor()})`;
}

const prodcertRunRedact = (email: string) =>
  `run-${email.slice(PRODCERT_RUN_PREFIX.length, email.lastIndexOf('@'))}`;

const FAMILIES: Record<TestAccountCleanupFamily, FamilyRules> = {
  'dogfood-tmp': {
    like: TMP_EMAIL_LIKE,
    maxAgeDays: EPHEMERAL_DOGFOOD_MAX_AGE_DAYS,
    isExpired: (email, createdAt, now) =>
      isExpiredEphemeralDogfoodAccount({ email, createdAt }, now),
    redact: email => `tmp-${tmpId(email)}`,
    rule: 'founder +dogfood-tmp-<id> address, internal-stamped, older than 7 days',
    extraGuard: () => unleasedGuard(),
  },
  'prodcert-run': {
    like: PRODCERT_RUN_LIKE,
    maxAgeDays: PRODCERT_RUN_MAX_AGE_DAYS,
    isExpired: (email, createdAt, now) =>
      PRODCERT_NEW_USER_EMAIL_PATTERN.test(email) &&
      now.getTime() - createdAt.getTime() >= PRODCERT_RUN_MAX_AGE_DAYS * DAY_MS,
    redact: prodcertRunRedact,
    rule: 'per-run prodcert address (browse-ready+synthetic-prodcert-RUNID at jov.ie), internal-stamped, older than 2 days, no lease',
    extraGuard: () => unleasedGuard(),
  },
  leased: {
    like: PRODCERT_RUN_LIKE,
    // The lease decides when; no age floor of its own.
    maxAgeDays: 0,
    isExpired: email => PRODCERT_NEW_USER_EMAIL_PATTERN.test(email),
    redact: prodcertRunRedact,
    rule: 'address minted by the lease service, lease expired or released, account created after the lease',
    extraGuard: now => expiredLeaseGuard(now),
  },
};

/** The accounts one sweep would remove, and why the others are left alone. */
async function matchAccounts(
  tx: TransactionType,
  family: FamilyRules,
  guard: SQL | undefined,
  now: Date
) {
  const rows = await tx
    .select({
      id: users.id,
      email: users.email,
      createdAt: users.createdAt,
      betterAuthUserId: users.betterAuthUserId,
      subscriptionId: users.stripeSubscriptionId,
    })
    .from(users)
    .where(guard);

  // A separate builder query, not a correlated `sql` subquery: Drizzle
  // drops table qualifiers inside `sql` fields of a single-table select, so
  // `users.id` there resolved to `feedback_items.id` and nothing was skipped.
  const uploaders =
    rows.length === 0
      ? []
      : await tx
          .selectDistinct({ userId: feedbackItems.userId })
          .from(feedbackItems)
          .where(
            and(
              inArray(
                feedbackItems.userId,
                rows.map(row => row.id)
              ),
              inArray(feedbackItems.source, [
                FOUNDER_REVIEW_SOURCE,
                FOUNDER_REVIEW_UPLOAD_LEASE_SOURCE,
              ])
            )
          );
  const withUploads = new Set(uploaders.map(row => row.userId));

  let skippedNotEphemeral = 0;
  let skippedBilling = 0;
  let skippedUploads = 0;
  const matched: (typeof rows)[number][] = [];
  for (const row of rows) {
    const email = row.email?.trim().toLowerCase() ?? '';
    if (!family.isExpired(email, row.createdAt, now)) {
      skippedNotEphemeral++;
    } else if (row.subscriptionId) {
      skippedBilling++;
    } else if (withUploads.has(row.id)) {
      skippedUploads++;
    } else {
      matched.push({ ...row, email });
    }
  }
  return { rows, matched, skippedNotEphemeral, skippedBilling, skippedUploads };
}

/**
 * Close the claim card of every account the `leased` sweep is about to
 * remove, and return the accounts that are ready to go. The claim is read
 * right before its card closes, because a payment can reopen it as a new
 * round with a new card.
 */
async function closeLeasedClaimCards(
  db: DogfoodTmpCleanupDb,
  match: (
    tx: TransactionType
  ) => Promise<{ readonly matched: readonly { readonly id: string }[] }>,
  closeClaimCard: ((card: LeasedClaimCard) => Promise<void>) | undefined
): Promise<ReadonlySet<string>> {
  const { matched } = await db.atomic(match);
  const ready = new Set<string>();
  for (const { id } of matched) {
    const profiles = await db.atomic(tx =>
      tx
        .select({
          profileId: creatorProfiles.id,
          settings: creatorProfiles.settings,
        })
        .from(creatorProfiles)
        .where(eq(creatorProfiles.userId, id))
    );
    const cards = profiles.flatMap(({ profileId, settings }) => {
      const claim = readClaimVerification(settings);
      return claim ? [{ profileId, reopenCount: claim.reopenCount ?? 0 }] : [];
    });
    if (cards.length > 0 && !closeClaimCard) continue;
    try {
      for (const card of cards) await closeClaimCard?.(card);
      ready.add(id);
    } catch {
      // Kept and counted as `skippedOpenClaimCard`; the next run retries.
    }
  }
  return ready;
}

export async function runDogfoodTmpCleanup(
  db: DogfoodTmpCleanupDb,
  options: {
    apply: boolean;
    /** Which test-account family to sweep; the founder tmp family by default. */
    family?: TestAccountCleanupFamily;
    now?: Date;
    sampleSize?: number;
    /** Return every matched account (redacted) with its rule. Read only. */
    inventory?: boolean;
    /**
     * Closes a leased account's claim card before its profile is deleted
     * (family `leased`, apply only). A rejection, or no closer at all, keeps
     * the account.
     */
    closeClaimCard?: (card: LeasedClaimCard) => Promise<void>;
    /** Runs after commit with the removed profiles' handles (cache busting). */
    afterRemoval?: (handles: readonly string[]) => Promise<void>;
  }
): Promise<DogfoodTmpCleanupReport> {
  const now = options.now ?? new Date();
  const familyName = options.family ?? 'dogfood-tmp';
  const family = FAMILIES[familyName];
  const cutoff = new Date(now.getTime() - family.maxAgeDays * DAY_MS);
  const guard = and(
    isNotNull(users.accountClass),
    isNull(users.deletedAt),
    family.maxAgeDays > 0
      ? lt(users.createdAt, cutoff)
      : lte(users.createdAt, cutoff),
    drizzleSql`lower(${users.email}) like ${family.like}`,
    drizzleSql`not exists (
      select 1 from ${testAccountLeases}
      where ${testAccountLeases.email} = lower(${USERS_EMAIL})
        and ${testAccountLeases.owner} = ${ORDINARY_RUN_PUBLICATION_OWNER}
        and ${testAccountLeases.purpose} = 'walk'
    )`,
    family.extraGuard?.(now)
  );

  const closesClaimCards = options.apply && familyName === 'leased';
  const readyToRemove = closesClaimCards
    ? await closeLeasedClaimCards(
        db,
        tx => matchAccounts(tx, family, guard, now),
        options.closeClaimCard
      )
    : null;

  const handles: string[] = [];
  const report = await db.atomic(async tx => {
    handles.length = 0;
    const {
      rows,
      matched: eligible,
      skippedNotEphemeral,
      skippedBilling,
      skippedUploads,
    } = await matchAccounts(tx, family, guard, now);
    const matched = readyToRemove
      ? eligible.filter(row => readyToRemove.has(row.id))
      : eligible;
    const skippedOpenClaimCard = eligible.length - matched.length;

    let removed = 0;
    let leasesClosed = 0;
    if (options.apply && matched.length > 0) {
      const ids = matched.map(row => row.id);
      // Agent drafts hold no user id; read them before the profiles go.
      const drafts = await tx
        .select({
          draftId: drizzleSql<
            string | null
          >`${creatorProfiles.settings}->'agentAcquisition'->>'draft_id'`,
        })
        .from(creatorProfiles)
        .where(inArray(creatorProfiles.userId, ids));

      // The fence re-asserts every guard, so a row that changed since the
      // read is left alone.
      const fenced = await tx
        .update(users)
        .set({
          name: null,
          email: null,
          stripeCustomerId: null,
          stripeSubscriptionId: null,
          waitlistEntryId: null,
          deletedAt: now,
          userStatus: 'banned',
          updatedAt: now,
        })
        .where(
          and(inArray(users.id, ids), isNull(users.stripeSubscriptionId), guard)
        )
        .returning({ id: users.id, betterAuthUserId: users.betterAuthUserId });
      const fencedIds = fenced.map(row => row.id);
      removed = fencedIds.length;

      if (fencedIds.length > 0) {
        const draftIds = drafts.flatMap(row =>
          row.draftId ? [row.draftId] : []
        );
        if (draftIds.length > 0) {
          await tx
            .delete(agentVisibilityDrafts)
            .where(inArray(agentVisibilityDrafts.id, draftIds));
        }
        const profiles = await tx
          .delete(creatorProfiles)
          .where(inArray(creatorProfiles.userId, fencedIds))
          .returning({ handle: creatorProfiles.usernameNormalized });
        handles.push(...profiles.map(profile => profile.handle));
        await tx
          .delete(preSaveTokens)
          .where(inArray(preSaveTokens.userId, fencedIds));
        await tx
          .delete(iosPushDevices)
          .where(inArray(iosPushDevices.userId, fencedIds));
        await tx
          .delete(feedbackItems)
          .where(inArray(feedbackItems.userId, fencedIds));
        await tx
          .delete(emailSuppressions)
          .where(inArray(emailSuppressions.createdBy, fencedIds));
        const baIds = fenced.flatMap(row =>
          row.betterAuthUserId ? [row.betterAuthUserId] : []
        );
        if (baIds.length > 0) {
          await tx.delete(baUsers).where(inArray(baUsers.id, baIds));
        }
        if (familyName === 'leased') {
          const fencedSet = new Set(fencedIds);
          const removedEmails = matched.flatMap(row =>
            fencedSet.has(row.id) && row.email ? [row.email] : []
          );
          const closed = await tx
            .update(testAccountLeases)
            .set({ closedAt: now, closedReason: 'removed' })
            .where(
              and(
                inArray(testAccountLeases.email, removedEmails),
                isNull(testAccountLeases.closedAt)
              )
            )
            .returning({ id: testAccountLeases.id });
          leasesClosed += closed.length;
        }
      }
    }

    if (options.apply && familyName === 'leased') {
      // Expired leases whose address never became an account close as
      // unused. A lease whose account still exists (skipped for billing or
      // uploads) stays open and is reported again on every run.
      const unused = await tx
        .update(testAccountLeases)
        .set({ closedAt: now, closedReason: 'unused' })
        .where(
          and(
            isNull(testAccountLeases.closedAt),
            lte(testAccountLeases.expiresAt, now),
            notExists(
              tx
                .select({ id: users.id })
                .from(users)
                .where(
                  drizzleSql`lower(${USERS_EMAIL}) = ${LEASES_EMAIL} and ${users.deletedAt} is null`
                )
            )
          )
        )
        .returning({ id: testAccountLeases.id });
      leasesClosed += unused.length;
    }

    return {
      mode: options.apply ? 'apply' : 'dry-run',
      cutoff: cutoff.toISOString(),
      candidates: rows.length,
      matched: matched.length,
      skippedNotEphemeral,
      skippedBilling,
      skippedUploads,
      removed,
      sample: matched
        .slice(0, options.sampleSize ?? 10)
        .map(row => family.redact(row.email ?? '')),
      ...(closesClaimCards ? { leasesClosed, skippedOpenClaimCard } : {}),
      ...(options.inventory
        ? {
            inventory: matched.map(row => ({
              ref: family.redact(row.email ?? ''),
              createdAt: row.createdAt.toISOString(),
              rule: family.rule,
            })),
          }
        : {}),
    } satisfies DogfoodTmpCleanupReport;
  });
  if (handles.length > 0) await options.afterRemoval?.(handles);
  return report;
}

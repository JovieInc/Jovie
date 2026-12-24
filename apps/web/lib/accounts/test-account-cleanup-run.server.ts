import 'server-only';

import { invalidateProfileCache } from '@/lib/cache/profile';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import { env } from '@/lib/env-server';
import { invalidateHandleCache } from '@/lib/onboarding/handle-availability-cache';
import { linearGraphql } from '@/lib/ovie/linear-coordination-live';
import {
  type DogfoodTmpCleanupDb,
  type DogfoodTmpCleanupReport,
  runDogfoodTmpCleanup,
} from './dogfood-tmp-cleanup';
import { closeLeasedClaimCard } from './leased-claim-card.server';
import type { LeasedClaimCard } from './leased-claim-cards';
import {
  type RevokeEndedTestAccountGrantsReport,
  revokeEndedTestAccountGrants,
} from './test-account-grant-revoke';

/**
 * The scheduled test-account cleanup (`frequent` cron sub-job, four slots a day).
 *
 *   - Applies family `leased`: agent test accounts whose lease expired or was
 *     released. The only family the schedule deletes.
 *   - Ends test-fixture grants whose time is up (B13): clears a time-boxed
 *     admin role, ends a granted plan and removes seeded rows. It never
 *     deletes a fixture account.
 *   - Counts the older families (founder `+dogfood-tmp`, per-run prodcert)
 *     read only. Accounts made before leases existed are deleted only after
 *     Tim has seen that list (2026-11-28), through a lease, never by hand.
 *
 * Every run prints one `[test-account-cleanup] run` line (counts, redacted
 * ids). A failed run prints `[test-account-cleanup] failed`, opens or
 * refreshes one Linear repair issue, and rethrows so the cron reports it.
 */

const JOVIE_TEAM_ID = 'bdc09edc-f91c-4a06-b308-74b4fcf093f8';
const REPAIR_LABEL = 'repair';
export const TEST_ACCOUNT_CLEANUP_REPAIR_FINGERPRINT =
  'test-account-cleanup-repair';

type Graphql = <T>(
  query: string,
  variables: Record<string, unknown>
) => Promise<T>;

export interface ScheduledTestAccountCleanupDeps {
  readonly db: DogfoodTmpCleanupDb;
  readonly graphql: Graphql;
  readonly afterRemoval: (handles: readonly string[]) => Promise<void>;
  readonly closeClaimCard: (card: LeasedClaimCard) => Promise<void>;
  readonly now?: Date;
}

export interface ScheduledTestAccountCleanupResult {
  readonly leased: DogfoodTmpCleanupReport;
  readonly grants: RevokeEndedTestAccountGrantsReport;
  readonly legacy: Record<
    'dogfood-tmp' | 'prodcert-run',
    Pick<
      DogfoodTmpCleanupReport,
      'matched' | 'skippedBilling' | 'skippedUploads'
    >
  >;
}

const defaultDeps = (): ScheduledTestAccountCleanupDeps => ({
  db: {
    atomic: fn =>
      runAtomicDbOperation(fn, {
        actorId: 'jovie-test-account-cleanup',
        system: true,
        retry: 'never',
      }),
  },
  graphql: linearGraphql,
  closeClaimCard: closeLeasedClaimCard,
  afterRemoval: async handles => {
    for (const handle of handles) {
      await invalidateHandleCache(handle);
      await invalidateProfileCache(handle);
    }
  },
});

export async function runScheduledTestAccountCleanup(
  deps: ScheduledTestAccountCleanupDeps = defaultDeps()
): Promise<ScheduledTestAccountCleanupResult> {
  const now = deps.now ?? new Date();
  try {
    const leased = await runDogfoodTmpCleanup(deps.db, {
      apply: true,
      family: 'leased',
      now,
      inboxMailboxBase: env.E2E_PROD_SIGNUP_EMAIL_BASE,
      afterRemoval: deps.afterRemoval,
      closeClaimCard: deps.closeClaimCard,
    });
    const grants = await deps.db.atomic(tx =>
      revokeEndedTestAccountGrants(tx, now)
    );
    const legacy = {} as ScheduledTestAccountCleanupResult['legacy'];
    for (const family of ['dogfood-tmp', 'prodcert-run'] as const) {
      const report = await runDogfoodTmpCleanup(deps.db, {
        apply: false,
        family,
        now,
        sampleSize: 0,
      });
      legacy[family] = {
        matched: report.matched,
        skippedBilling: report.skippedBilling,
        skippedUploads: report.skippedUploads,
      };
    }
    const result = { leased, grants, legacy };
    console.info(
      '[test-account-cleanup] run',
      JSON.stringify({
        at: now.toISOString(),
        removed: leased.removed,
        matched: leased.matched,
        leasesClosed: leased.leasesClosed ?? 0,
        skippedBilling: leased.skippedBilling,
        skippedUploads: leased.skippedUploads,
        skippedOpenClaimCard: leased.skippedOpenClaimCard ?? 0,
        sample: leased.sample,
        grantsEnded: grants.byKind,
        legacyAwaitingReview: legacy,
      })
    );
    return result;
  } catch (error) {
    const cause = error instanceof Error ? error.message : String(error);
    console.error(
      '[test-account-cleanup] failed',
      JSON.stringify({ at: now.toISOString(), cause: cause.slice(0, 200) })
    );
    await fileTestAccountCleanupRepair(deps.graphql, {
      at: now,
      cause,
    });
    throw error;
  }
}

/**
 * One open Linear repair issue for a failing cleanup; later failures add a
 * comment. Never silent: when filing itself fails, that is logged too.
 */
export async function fileTestAccountCleanupRepair(
  graphql: Graphql,
  failure: { at: Date; cause: string }
): Promise<'filed' | 'failed'> {
  const fp = TEST_ACCOUNT_CLEANUP_REPAIR_FINGERPRINT;
  const line = `Latest: ${failure.at.toISOString()} cause=${failure.cause.slice(0, 200)}`;
  try {
    const found = await graphql<{
      issues: {
        nodes: Array<{ id: string; title: string; state: { type: string } }>;
      };
    }>(
      `query FindTestAccountCleanupRepair($fp: String!) { issues(filter: { team: { id: { eq: "${JOVIE_TEAM_ID}" } }, title: { contains: $fp } }, first: 10) { nodes { id title state { type } } } }`,
      { fp }
    );
    const open = found.issues.nodes.find(
      node =>
        node.title.includes(fp) &&
        node.state.type !== 'completed' &&
        node.state.type !== 'canceled'
    );
    if (open) {
      await graphql(
        `mutation NoteTestAccountCleanupRepair($id: String!, $body: String!) { commentCreate(input: { issueId: $id, body: $body }) { success } }`,
        { id: open.id, body: `Test-account cleanup failed again.\n${line}` }
      );
    } else {
      const labels = await graphql<{
        issueLabels: { nodes: Array<{ id: string; name: string }> };
      }>(
        `query RepairLabel($name: String!) { issueLabels(filter: { name: { eq: $name } }, first: 5) { nodes { id name } } }`,
        { name: REPAIR_LABEL }
      );
      const labelIds = labels.issueLabels.nodes
        .filter(node => node.name === REPAIR_LABEL)
        .map(node => node.id)
        .slice(0, 1);
      await graphql(
        `mutation OpenTestAccountCleanupRepair($title: String!, $description: String!, $labelIds: [String!]) { issueCreate(input: { teamId: "${JOVIE_TEAM_ID}", title: $title, description: $description, priority: 2, labelIds: $labelIds }) { success } }`,
        {
          title: `${fp} Test-account cleanup is failing`,
          description: [
            'The scheduled test-account cleanup (`frequent` cron sub-job `testAccountCleanup`) failed, so expired agent test accounts are not being removed.',
            '',
            'Find the cause from the "test-account-cleanup failed" log line, fix it, and close this issue. Later failures add a comment here.',
            '',
            line,
          ].join('\n'),
          labelIds,
        }
      );
    }
    return 'filed';
  } catch (error) {
    console.error(
      '[test-account-cleanup] repair unfiled',
      JSON.stringify({
        cause: error instanceof Error ? error.message.slice(0, 120) : 'unknown',
      })
    );
    return 'failed';
  }
}

type SubJobRunner<T> = (
  name: string,
  fn: () => Promise<Record<string, unknown>>
) => Promise<T>;

/**
 * UTC hours at which the shared `frequent` scheduler runs the cleanup (its
 * first slot of the hour, minute under 30): four runs a day, so a released
 * account is gone within about six hours. No cron of its own
 * (canon/schedulers.json: one shared scheduler per platform).
 */
export const TEST_ACCOUNT_CLEANUP_UTC_HOURS: readonly number[] = [1, 7, 13, 19];

export function isTestAccountCleanupSlot(now: Date): boolean {
  return (
    TEST_ACCOUNT_CLEANUP_UTC_HOURS.includes(now.getUTCHours()) &&
    now.getUTCMinutes() < 30
  );
}

/** The `frequent` cron's slot for the test-account cleanup. */
export async function testAccountCleanupCronJob<T>(
  now: Date,
  run: SubJobRunner<T>,
  sweep: () => Promise<ScheduledTestAccountCleanupResult> = () =>
    runScheduledTestAccountCleanup()
): Promise<T | { success: true; skipped: true }> {
  if (!isTestAccountCleanupSlot(now)) return { success: true, skipped: true };
  return run('testAccountCleanup', async () => {
    const { leased, grants, legacy } = await sweep();
    return {
      removed: leased.removed,
      grantsEnded: grants.revoked,
      matched: leased.matched,
      leasesClosed: leased.leasesClosed ?? 0,
      skippedBilling: leased.skippedBilling,
      skippedUploads: leased.skippedUploads,
      skippedOpenClaimCard: leased.skippedOpenClaimCard ?? 0,
      legacyAwaitingReview: legacy,
    };
  });
}

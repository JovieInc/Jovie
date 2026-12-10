import 'server-only';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  and,
  sql as drizzleSql,
  eq,
  inArray,
  isNull,
  notExists,
  or,
} from 'drizzle-orm';
import { effectiveIsAdmin } from '@/lib/admin/effective-admin';
import { DEFAULT_DEV_TEST_AUTH_EMAILS } from '@/lib/auth/dev-test-auth-identity';
import { users } from '@/lib/db/schema/auth';
import { baUsers } from '@/lib/db/schema/better-auth';
import { creatorProfiles, userProfileClaims } from '@/lib/db/schema/profiles';
import { waitlistAuditLogs, waitlistEntries } from '@/lib/db/schema/waitlist';
import { normalizeEmail } from '@/lib/utils/email';
import { checkPrivateFixtureDatabase } from '../../../../scripts/claim-test-environment.mjs';
import { PRIVATE_LAUNCH_FIXTURE as fixture } from './prodcert-identities';

export async function provisionPrivateLaunchFixture(input: {
  appUserId: string;
  providerId: string;
  apply?: boolean;
}) {
  const refuse = () => new Error('Private launch fixture unavailable.');
  const branchId = process.env.CLAIM_EXPECTED_BRANCH_ID;
  const url = process.env.DATABASE_URL;
  const configuredAdminEmail = process.env.E2E_CLERK_ADMIN_USERNAME;
  const fixtureEmail = normalizeEmail(fixture.email);
  if (
    !branchId ||
    !url ||
    fixtureEmail === DEFAULT_DEV_TEST_AUTH_EMAILS.admin ||
    (configuredAdminEmail &&
      fixtureEmail === normalizeEmail(configuredAdminEmail)) ||
    !(await checkPrivateFixtureDatabase(process.env)).ok ||
    (await promisify(execFile)('git', ['rev-parse', 'HEAD'])).stdout.trim() !==
      process.env.DOGFOOD_RESOLVED_SHA
  )
    throw refuse();
  const database = decodeURIComponent(new URL(url).pathname.slice(1));
  const { runAtomicDbOperation } = await import('@/lib/db/legacy-transaction');
  return runAtomicDbOperation(
    async tx => {
      const target = await tx.execute<{ matches: boolean }>(drizzleSql`
      SELECT current_setting('neon.branch_id', true) = ${branchId}
        AND current_database() = ${database} AS matches`);
      if (target.rows[0]?.matches !== true) throw refuse();

      const accountQuery = tx
        .select({ id: users.id })
        .from(users)
        .innerJoin(baUsers, eq(baUsers.id, users.betterAuthUserId))
        .innerJoin(
          waitlistEntries,
          eq(waitlistEntries.id, users.waitlistEntryId)
        )
        .where(
          and(
            eq(users.id, input.appUserId),
            eq(baUsers.id, input.providerId),
            eq(users.email, fixture.email),
            eq(baUsers.email, fixture.email),
            eq(baUsers.emailVerified, true),
            eq(users.accountClass, 'internal'),
            eq(effectiveIsAdmin, false),
            isNull(users.deletedAt),
            isNull(users.activeProfileId),
            inArray(users.userStatus, [
              'waitlist_approved',
              'onboarding_incomplete',
              'active',
            ]),
            eq(users.plan, 'free'),
            eq(users.isPro, false),
            isNull(users.stripeCustomerId),
            eq(waitlistEntries.email, fixture.email),
            eq(waitlistEntries.emailNormalized, fixture.email),
            eq(waitlistEntries.canonical, true),
            isNull(waitlistEntries.blockedAt),
            isNull(waitlistEntries.rejectedAt),
            isNull(waitlistEntries.expiredAt),
            inArray(waitlistEntries.status, [
              'approved',
              'invited',
              'signed_up',
            ]),
            notExists(
              tx
                .select({ id: userProfileClaims.id })
                .from(userProfileClaims)
                .where(eq(userProfileClaims.userId, users.id))
            ),
            notExists(
              tx
                .select({ id: creatorProfiles.id })
                .from(creatorProfiles)
                .where(
                  or(
                    eq(creatorProfiles.id, fixture.profileId),
                    eq(creatorProfiles.userId, users.id),
                    eq(
                      drizzleSql`lower(btrim(${creatorProfiles.username}))`,
                      fixture.handle
                    ),
                    eq(
                      drizzleSql`lower(btrim(${creatorProfiles.usernameNormalized}))`,
                      fixture.handle
                    )
                  )
                )
            )
          )
        );
      const [account] = await (input.apply === true
        ? accountQuery.for('update')
        : accountQuery);
      if (!account) throw refuse();
      const [reference] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.activeProfileId, fixture.profileId))
        .limit(1);
      if (reference) throw refuse();
      const [approval] = await tx
        .select({ id: waitlistAuditLogs.id })
        .from(waitlistAuditLogs)
        .innerJoin(
          users,
          eq(users.waitlistEntryId, waitlistAuditLogs.waitlistEntryId)
        )
        .where(
          and(
            eq(users.id, account.id),
            eq(waitlistAuditLogs.actorType, 'admin'),
            inArray(waitlistAuditLogs.toStatus, ['approved', 'invited'])
          )
        )
        .limit(1);
      if (!approval) throw refuse();
      if (input.apply !== true)
        return 'dry-run: one private row; nothing written';

      await tx.insert(creatorProfiles).values({
        id: fixture.profileId,
        username: fixture.handle,
        usernameNormalized: fixture.handle,
        creatorType: 'artist',
        isPublic: false,
        isClaimed: false,
        marketingOptOut: true,
        settings: { isSyntheticTestProfile: true, searchable: false },
      });
      return 'provisioned: one private unclaimed row';
    },
    { actorId: 'system_private_launch_provision', system: true, retry: 'never' }
  );
}

import { isNull } from 'drizzle-orm';
import type { DbOrTransaction } from '@/lib/db';
import { testAccountGrants } from '@/lib/db/schema/test-account-grants';
import {
  releaseTestAccountFixture,
  revokeEndedTestAccountGrants,
} from './test-account-grant-revoke';
import { grantTestAccountFixture } from './test-account-grants';

/**
 * The one command behind `pnpm test-account:grant` and the
 * `Test account grants` workflow (B13). Agents ask through the workflow; the
 * tested grant service is the only thing that writes.
 *
 *   grant   --fixture NAME --owner AGENT --run RUN [--ttl-hours N]
 *   release --fixture NAME        end the grant now and clear it
 *   status                        list open grants (reads only)
 */
export const TEST_ACCOUNT_GRANT_RECEIPT_SCHEMA =
  'jovie.test-account-grant-receipt/v1';

export interface TestAccountGrantCommandInput {
  readonly command: string;
  readonly fixture?: string;
  readonly owner?: string;
  readonly run?: string;
  readonly ttlHours?: string;
  readonly now?: Date;
}

export async function runTestAccountGrantCommand(
  db: DbOrTransaction,
  input: TestAccountGrantCommandInput
): Promise<{
  readonly ok: boolean;
  readonly receipt: Record<string, unknown>;
}> {
  const now = input.now ?? new Date();
  const base = {
    schema: TEST_ACCOUNT_GRANT_RECEIPT_SCHEMA,
    command: input.command,
    at: now.toISOString(),
  };
  switch (input.command) {
    case 'grant': {
      const ttl =
        input.ttlHours === undefined ? undefined : Number(input.ttlHours);
      const result = await grantTestAccountFixture(db, {
        fixture: input.fixture ?? '',
        owner: input.owner ?? '',
        runId: input.run ?? '',
        ttlHours: ttl,
        now,
      });
      return { ok: result.ok, receipt: { ...base, result } };
    }
    case 'release': {
      const result = await releaseTestAccountFixture(db, {
        fixture: input.fixture ?? '',
        now,
      });
      const cleared = result.ok
        ? await revokeEndedTestAccountGrants(db, now)
        : null;
      return { ok: result.ok, receipt: { ...base, result, cleared } };
    }
    case 'status': {
      const open = await db
        .select({
          kind: testAccountGrants.kind,
          email: testAccountGrants.email,
          owner: testAccountGrants.owner,
          runId: testAccountGrants.runId,
          expiresAt: testAccountGrants.expiresAt,
        })
        .from(testAccountGrants)
        .where(isNull(testAccountGrants.revokedAt));
      return {
        ok: true,
        receipt: {
          ...base,
          open: open.map(row => ({
            ...row,
            expiresAt: row.expiresAt.toISOString(),
          })),
        },
      };
    }
    default:
      return {
        ok: false,
        receipt: { ...base, result: { ok: false, reason: 'invalid_input' } },
      };
  }
}

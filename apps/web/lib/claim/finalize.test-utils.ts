/**
 * Test helpers for finalize.ts: a chainable transaction mock shared by
 * finalize.test.ts.
 */
import { vi } from 'vitest';

/**
 * Builds a fully-chainable `tx` mock covering every call shape `finalize.ts`
 * makes: select().from().where().for('update').limit(1), update().set().where(),
 * and insert().values() — the last of which must behave both as a directly
 * awaitable promise (profileOwnershipLog insert) and as a chain root for
 * .onConflictDoNothing()/.onConflictDoUpdate() (userProfileClaims, users).
 */
/** Raw drizzle-shaped mocks; the test file casts `tx` to DbOrTransaction. */
export function createRawTxMock(selectResultsQueue: unknown[][]) {
  const selectQueue = [...selectResultsQueue];
  const limitMock = vi.fn((_n: number) =>
    Promise.resolve(selectQueue.shift() ?? [])
  );
  const forMock = vi.fn((_mode: unknown) => ({ limit: limitMock }));
  const selectWhereMock = vi.fn((_condition: unknown) => ({ for: forMock }));
  const fromMock = vi.fn((_table: unknown) => ({ where: selectWhereMock }));
  const selectMock = vi.fn((_columns: unknown) => ({ from: fromMock }));

  const updateReturningMock = vi.fn((_columns: unknown) =>
    Promise.resolve([{ id: 'profile-1' }])
  );
  const updateWhereMock = vi.fn((_condition: unknown) =>
    Object.assign(Promise.resolve(undefined), {
      returning: updateReturningMock,
    })
  );
  const updateSetMock = vi.fn((_payload: Record<string, unknown>) => ({
    where: updateWhereMock,
  }));
  const updateMock = vi.fn((_table: unknown) => ({ set: updateSetMock }));

  const insertReturningMock = vi.fn((_columns: unknown) =>
    Promise.resolve([{ id: 'provisioned-user-id' }])
  );
  const onConflictDoUpdateMock = vi.fn((_payload: Record<string, unknown>) => ({
    returning: insertReturningMock,
  }));
  const onConflictDoNothingMock = vi.fn(() => Promise.resolve(undefined));
  const insertValuesMock = vi.fn((_payload: Record<string, unknown>) => {
    const thenable = Promise.resolve(undefined) as Promise<undefined> & {
      onConflictDoUpdate: typeof onConflictDoUpdateMock;
      onConflictDoNothing: typeof onConflictDoNothingMock;
    };
    thenable.onConflictDoUpdate = onConflictDoUpdateMock;
    thenable.onConflictDoNothing = onConflictDoNothingMock;
    return thenable;
  });
  const insertMock = vi.fn((_table: unknown) => ({ values: insertValuesMock }));

  // pg_advisory_xact_lock for the per-user claim lock (lockUserProfileClaims).
  const executeMock = vi.fn((_query: unknown) => Promise.resolve(undefined));

  const tx = {
    select: selectMock,
    update: updateMock,
    insert: insertMock,
    execute: executeMock,
  };

  return {
    tx,
    executeMock,
    selectMock,
    fromMock,
    selectWhereMock,
    forMock,
    limitMock,
    updateMock,
    updateSetMock,
    updateWhereMock,
    updateReturningMock,
    insertMock,
    insertValuesMock,
    onConflictDoUpdateMock,
    insertReturningMock,
    onConflictDoNothingMock,
  };
}

import type { Client, Pool, PoolClient } from '@neondatabase/serverless';
import { sql as drizzleSql } from 'drizzle-orm';
import { unwrapPgError } from '../errors';
import {
  boundDbWait,
  currentDbDeadline,
  currentDbWorkload,
  DB_DEADLINES,
  QueryTimeoutError,
  remainingDbTime,
} from './deadline';
import { logDbError } from './logging';
import { preserveTransactionErrors } from './transaction-errors';
import type { DbType, TransactionType as Transaction } from './types';

type Options = Parameters<DbType['transaction']>[1];
type RunTransaction = <T>(
  client: PoolClient,
  operation: (tx: Transaction) => Promise<T>,
  config?: Options
) => Promise<T>;

/** Own the connection from checkout through confirmed cleanup or disposal. */
export function createPinnedTransaction(
  pool: Pool,
  runTransaction: RunTransaction,
  resolveAcquisitionTimeoutMs: () => number,
  resolveStatementTimeoutMs: () => number
) {
  const getBudget = () => DB_DEADLINES[currentDbWorkload()];

  function statementBudget(
    remaining: number,
    budget: ReturnType<typeof getBudget>
  ) {
    return Math.min(
      remaining - Math.min(budget.cleanupMs, Math.floor(remaining / 4)),
      budget.sqlMs,
      resolveStatementTimeoutMs()
    );
  }

  async function applyDeadline(tx: Transaction, deadline: number) {
    const budget = getBudget();
    const remaining = remainingDbTime(deadline, 'SQL');
    const statement = statementBudget(remaining, budget);
    const result = await tx.execute<{
      transaction_limit: string | null;
    }>(drizzleSql`SELECT
      set_config('statement_timeout', ${String(statement)}, true),
      set_config('lock_timeout', ${String(Math.min(statement, budget.lockMs))}, true),
      set_config('idle_in_transaction_session_timeout', ${String(remaining)}, true),
      CASE WHEN current_setting('transaction_timeout', true) IS NOT NULL
        THEN set_config('transaction_timeout', ${String(remaining)}, true)
      END AS transaction_limit`);
    return result.rows[0]?.transaction_limit === null;
  }

  return async function runPinned<T>(
    callback: (tx: Transaction, client: PoolClient) => Promise<T>,
    config?: Options
  ): Promise<T> {
    const deadline = currentDbDeadline();
    const budget = getBudget();
    const acquisitionDeadline =
      deadline === undefined
        ? undefined
        : performance.now() +
          Math.min(
            budget.acquisitionMs,
            resolveAcquisitionTimeoutMs(),
            remainingDbTime(deadline, 'acquisition')
          );
    let expired: QueryTimeoutError | undefined;
    const checkout = pool.connect().then(client => {
      if (
        acquisitionDeadline !== undefined &&
        performance.now() >= acquisitionDeadline
      ) {
        expired ??= new QueryTimeoutError(
          'Database acquisition deadline exceeded'
        );
      }
      if (expired) {
        client.release(expired);
        throw expired;
      }
      return client;
    });
    const checkedOutClient =
      acquisitionDeadline === undefined
        ? await checkout
        : await boundDbWait(
            checkout,
            acquisitionDeadline,
            'acquisition',
            error => {
              expired = error;
            }
          );
    let releaseError: Error | undefined;
    const state: NonNullable<Parameters<typeof preserveTransactionErrors>[2]> =
      {};
    try {
      if (deadline !== undefined) remainingDbTime(deadline, 'transaction');
      const cleanup =
        deadline === undefined ? undefined : Promise.withResolvers<number>();
      let refreshStatementBudget = false;
      let statementQueue: Promise<unknown> = Promise.resolve();
      const scopedQuery = new Proxy(checkedOutClient.query, {
        apply(target, receiver, args) {
          const text = typeof args[0] === 'string' ? args[0] : args[0]?.text;
          // Older servers need a fresh timeout before each statement. Leave
          // transaction control statements available even after SQL has failed.
          if (
            !refreshStatementBudget ||
            deadline === undefined ||
            /^(?:commit|rollback|savepoint|release)\b/i.test(text)
          ) {
            return Reflect.apply(target, checkedOutClient, args);
          }
          const work = statementQueue.then(async () => {
            const remaining = remainingDbTime(deadline, 'SQL');
            const statement = statementBudget(remaining, budget);
            await checkedOutClient.query(
              "SELECT set_config('statement_timeout', $1, true)",
              [String(statement)]
            );
            remainingDbTime(deadline, 'SQL');
            return Reflect.apply(target, checkedOutClient, args);
          });
          statementQueue = work.catch(() => {});
          return work;
        },
      });
      const client =
        deadline === undefined
          ? checkedOutClient
          : new Proxy(checkedOutClient, {
              get(target, key, receiver) {
                return key === 'query'
                  ? scopedQuery
                  : Reflect.get(target, key, receiver);
              },
            });
      const operation = (tx: Transaction) =>
        preserveTransactionErrors(
          tx,
          async handle => {
            try {
              if (deadline !== undefined) {
                refreshStatementBudget = await applyDeadline(handle, deadline);
                remainingDbTime(deadline, 'SQL');
              }
              const result = await callback(handle, checkedOutClient);
              if (deadline !== undefined) remainingDbTime(deadline, 'commit');
              return result;
            } finally {
              cleanup?.resolve(performance.now() + budget.cleanupMs);
            }
          },
          state
        );
      const transaction = runTransaction(client, operation, config);
      if (deadline === undefined) return await transaction;
      return await boundDbWait(
        transaction,
        deadline,
        'transaction cleanup',
        error => {
          (checkedOutClient as PoolClient & Client).connection.stream.destroy();
          logDbError(
            'transaction_deadline_disposal',
            error,
            {},
            { asBreadcrumb: true }
          );
        },
        cleanup?.promise
      );
    } catch (error) {
      const code = unwrapPgError(error).code;
      if (
        deadline === undefined ||
        state.rollbackFailure ||
        (code !== '57014' && code !== '55P03')
      ) {
        releaseError =
          error instanceof Error ? error : new Error(String(error));
      }
      throw error;
    } finally {
      checkedOutClient.release(releaseError);
    }
  };
}

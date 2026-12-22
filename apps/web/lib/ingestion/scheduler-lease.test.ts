// @vitest-environment node
/**
 * Ingestion job leases on real PostgreSQL (PGlite with the production
 * migrations): a worker whose job was requeued as stuck and re-claimed can no
 * longer finish or fail it. Mirrors scripts/formal/models/job-lease.tla.ts.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

vi.mock('./status-manager', () => ({
  IngestionStatusManager: {
    handleStuckJobs: vi.fn(),
    recordErrorForRetry: vi.fn(),
    markFailedAfterRetries: vi.fn(),
  },
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));

import type { DbOrTransaction } from '@/lib/db';
import { claimPendingJobs, failJob, succeedJob } from './scheduler';

let client: PGlite;
let tx: DbOrTransaction;

beforeAll(async () => {
  client = new PGlite();
  const dir = path.join(process.cwd(), 'drizzle', 'migrations');
  const journal = JSON.parse(
    readFileSync(path.join(dir, 'meta', '_journal.json'), 'utf8')
  ) as { entries: { tag: string }[] };
  for (const { tag } of journal.entries) {
    await client.exec(
      readFileSync(path.join(dir, `${tag}.sql`), 'utf8').replaceAll(
        '--> statement-breakpoint',
        ''
      )
    );
  }
  tx = drizzle(client) as unknown as DbOrTransaction;
}, 120_000);

afterAll(async () => client?.close());

beforeEach(async () => {
  await client.exec('delete from ingestion_jobs');
  await client.query(
    `insert into ingestion_jobs (job_type, payload, run_at, max_attempts)
     values ('import_linktree', '{"sourceUrl":"https://linktr.ee/lease"}', now() - interval '1 minute', 3)`
  );
});

async function row() {
  const { rows } = await client.query<{ status: string; attempts: number }>(
    'select status, attempts from ingestion_jobs'
  );
  return rows[0]!;
}

/** Worker A claims, stalls past the stuck window, worker B re-claims. */
async function zombieAndHolder() {
  const [zombie] = await claimPendingJobs(tx, new Date(), 1);
  await client.exec(
    `update ingestion_jobs set updated_at = now() - interval '21 minutes'`
  );
  const [holder] = await claimPendingJobs(tx, new Date(), 1);
  expect(zombie?.attempts).toBe(1);
  expect(holder?.attempts).toBe(2);
  return { zombie: zombie!, holder: holder! };
}

describe('ingestion job lease fencing', () => {
  it("drops a stale worker's success while the new holder runs the job", async () => {
    const { zombie } = await zombieAndHolder();
    await succeedJob(tx, zombie);
    expect(await row()).toEqual({ status: 'processing', attempts: 2 });
  });

  it("drops a stale worker's failure instead of pushing the running job back to pending", async () => {
    const { zombie } = await zombieAndHolder();
    await failJob(tx, zombie, 'stale worker timed out', {
      reason: 'transient',
    });
    expect(await row()).toEqual({ status: 'processing', attempts: 2 });
  });

  it('lets the current holder finish the job', async () => {
    const { zombie, holder } = await zombieAndHolder();
    await succeedJob(tx, holder);
    await failJob(tx, zombie, 'late', { reason: 'permanent' });
    expect(await row()).toEqual({ status: 'succeeded', attempts: 2 });
  });
});

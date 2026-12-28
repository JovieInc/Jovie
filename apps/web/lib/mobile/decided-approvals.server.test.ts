// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/pglite';
import { NextRequest } from 'next/server';
import { afterAll, expect, it, vi } from 'vitest';
import { PATCH } from '@/app/api/mobile/v1/tasks/[id]/route';
import { tasks } from '@/lib/db/schema/tasks';
import { readDecidedApprovals } from './decided-approvals.server';

const client = await PGlite.create();
const database = drizzle(client);
vi.mock('@/lib/db', () => ({
  get db() {
    return database;
  },
}));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: (work: (tx: unknown) => Promise<unknown>) =>
    database.transaction(work),
}));
vi.mock('./task-access', () => ({
  mobileTaskAccess: {
    authorize: async () => ({
      ok: true,
      auth: { actorId: 'owner', profileId: 'artist' },
    }),
  },
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
afterAll(() => client.close());

it('only reads completed customer decisions for this recipient and artist', async () => {
  await client.exec(`
CREATE TABLE profile_action_approvals (id text, creator_profile_id text);
CREATE TABLE workflow_runs (id text, user_id text, step_outputs jsonb);
CREATE TABLE approval_queue_items (id text,title text,decision text,decided_at timestamptz default now(),workspace text default 'customer', recipient_user_id text default 'owner',state text default 'decided',source text default 'profile-approval',source_ref text,payload jsonb);
INSERT INTO profile_action_approvals VALUES ('mine','artist'),('foreign','other');
INSERT INTO workflow_runs VALUES ('run','owner','{"designPartner":{"creatorProfileId":"artist"}}');
INSERT INTO approval_queue_items (id,decision,source_ref,workspace,recipient_user_id,state) VALUES
('a','approve','mine','customer','owner','decided'),
('b','reject','foreign','customer','owner','decided'),
('c','approve','mine','ov','owner','decided'),
('d','reject','mine','customer','another','decided'),
('e',null,'mine','customer','owner','open');
INSERT INTO approval_queue_items (id,decision,source,payload) VALUES ('f','reject','release-draft','{"runId":"run"}');
`);
  const decisions = await readDecidedApprovals('owner', 'artist');
  expect(decisions.map(item => item.id)).toEqual(['f', 'a']);
  expect(decisions[0]).not.toHaveProperty('payload');
});
it('checks ownership and versions in the real task transaction', async () => {
  const types: Record<string, string> = {
    mutation_version: 'integer',
    completed_at: 'timestamp',
    updated_at: 'timestamp',
    metadata: 'jsonb',
  };
  const columns = getTableConfig(tasks).columns.map(
    ({ name }) => `"${name}" ${types[name] ?? 'text'}`
  );
  const mine = '6373bb58-63cb-4802-a22c-f4035ded5013';
  const other = '9fe99fb4-fd64-405f-866b-a26391069eff';
  await client.exec(`CREATE TABLE tasks (${columns.join(',')});
INSERT INTO tasks (id,creator_profile_id,status,mutation_version) VALUES ('${mine}','artist','todo',1),('${other}','other','todo',1);`);
  function change(id: string, status: string, expectedMutationVersion: number) {
    return PATCH(
      new NextRequest('https://example.test/api/mobile/v1/tasks/' + id, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status, expectedMutationVersion }),
      }),
      { params: Promise.resolve({ id }) }
    );
  }
  expect((await change(other, 'done', 1)).status).toBe(404);
  expect(await (await change(mine, 'done', 1)).json()).toMatchObject({
    status: 'done',
    mutationVersion: 2,
    completedAt: expect.any(String),
  });
  expect((await change(mine, 'todo', 1)).status).toBe(409);
  expect(await (await change(mine, 'todo', 2)).json()).toMatchObject({
    status: 'todo',
    mutationVersion: 3,
    completedAt: null,
  });
});

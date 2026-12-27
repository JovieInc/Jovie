import { randomUUID } from 'node:crypto';
import type { Client } from '@neondatabase/serverless';
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import { expect } from 'vitest';
import { instantiateReleaseTasks } from '@/app/app/(shell)/dashboard/releases/task-actions';
import { createSchemaDb } from '@/lib/db/client/schema-db';
import { chatConversations } from '@/lib/db/schema/chat';
import { tasks } from '@/lib/db/schema/tasks';
import { createTaskInTransaction } from '@/lib/tasks/mutations.server';
import { connectNeonCertificationClient } from './neon-certification-client';

export const TASK_FIXTURE_NOW = '2026-11-26T18:00:00.000Z';

export function taskFixtureColumns(table: PgTable, temporary: boolean) {
  const config = getTableConfig(table);
  const columns = config.columns.map(column => {
    const type =
      temporary && table === tasks && column.name === 'status'
        ? 'pg_temp.release_task_status'
        : column.getSQLType() === 'uuid'
          ? 'uuid'
          : ({
              boolean: 'boolean',
              number: 'integer',
              date: 'timestamp',
              json: 'jsonb',
              array: 'text[]',
            }[column.dataType] ?? 'text');
    let defaults = '';
    if (column.name === 'id')
      defaults = ' PRIMARY KEY DEFAULT gen_random_uuid()';
    else if (table === tasks && column.name === 'status')
      defaults = " DEFAULT 'todo'";
    else if (column.name === 'mutation_version') defaults = ' DEFAULT 1';
    else if (column.name === 'created_at' || column.name === 'updated_at')
      defaults = ` DEFAULT '${TASK_FIXTURE_NOW}'::timestamp`;
    return `"${column.name}" ${type}${defaults}`;
  });

  return columns;
}

// Temporary tables are private to one session. Shadow them in an isolated
// schema visible only to the two connections participating in this test.
export async function checkConcurrentTaskCreation(
  client: Client,
  target: Parameters<typeof connectNeonCertificationClient>[0],
  profile: string,
  release: string,
  kind: 'task' | 'release'
) {
  const schema = 'task_race_' + randomUUID().replaceAll('-', '');
  const peer = await connectNeonCertificationClient(target);
  let owned = false;
  try {
    await client.query(`CREATE SCHEMA ${schema}`);
    owned = true;
    await client.query(`SET search_path TO ${schema}, pg_temp`);
    await peer.client.query(`SET search_path TO ${schema}`);
    await client.query(`CREATE TABLE creator_profiles (id uuid PRIMARY KEY, next_task_number integer, updated_at timestamp);
      CREATE TABLE discog_releases (id uuid PRIMARY KEY, creator_profile_id uuid, status text, release_date timestamp);
      CREATE TABLE release_task_catalog (slug text, useful_after_release boolean);
      CREATE TABLE chat_conversations (${taskFixtureColumns(chatConversations, false).join(',')});
      CREATE TABLE tasks (${taskFixtureColumns(tasks, false).join(',')});
      CREATE UNIQUE INDEX tasks_creator_task_number_unique ON tasks(creator_profile_id,task_number)`);
    await client.query('INSERT INTO creator_profiles VALUES ($1,223)', [
      profile,
    ]);
    await client.query('INSERT INTO discog_releases VALUES ($1,$2)', [
      release,
      profile,
    ]);
    await client.query(
      'INSERT INTO tasks(creator_profile_id,task_number,deleted_at) VALUES ($1,223,NULL), ($1,240,now())',
      [profile]
    );

    const first = createSchemaDb(client);
    const second = createSchemaDb(peer.client);
    const pid = (await peer.client.query('SELECT pg_backend_pid() as pid'))
      .rows[0].pid;
    const competing: ReturnType<typeof createTaskInTransaction>[] = [];
    let saved;

    try {
      await first.transaction(async tx => {
        await client.query('SELECT id FROM creator_profiles FOR UPDATE');
        competing.push(
          second.transaction(other =>
            createTaskInTransaction(other, profile, { title: 'Second' })
          )
        );
        // Prove overlap at the allocator instead of relying on request timing.
        await expect
          .poll(
            async () =>
              (
                await client.query(
                  'SELECT pg_backend_pid() = ANY(pg_blocking_pids($1)) AS blocked',
                  [pid]
                )
              ).rows[0].blocked,
            { timeout: 5000 }
          )
          .toBe(true);
        if (kind === 'release') {
          await instantiateReleaseTasks(release);
        } else {
          const created = await createTaskInTransaction(tx, profile, {
            title: 'First',
          });
          expect(created.taskNumber).toBe(241);
        }
      });
    } finally {
      [saved] = await Promise.all(competing);
    }
    const { rows } = await client.query(
      'SELECT id,task_number FROM tasks WHERE task_number > 240 ORDER BY task_number'
    );
    if (kind === 'task') expect(rows).toHaveLength(2);
    else expect(rows.length).toBeGreaterThan(2);
    expect(rows.map(row => row.task_number)).toEqual(
      rows.map((_, index) => 241 + index)
    );
    expect(rows.at(-1)).toMatchObject({
      id: saved.id,
      task_number: saved.taskNumber,
    });
  } finally {
    await peer.close();
    await client.query('RESET search_path');
    if (owned) await client.query(`DROP SCHEMA ${schema} CASCADE`);
  }
}

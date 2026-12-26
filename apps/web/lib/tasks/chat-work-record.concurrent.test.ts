// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { count } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { tasks } from '@/lib/db/schema/tasks';
import { ensureChatWorkRecord } from './chat-work-record';
import { getTaskListWhereClause } from './readers.server';

const client = new PGlite();
const database = drizzle(client);
vi.mock('@/lib/db', () => ({
  get db() {
    return database;
  },
}));

afterAll(async () => {
  await client.close();
});

beforeAll(async () => {
  // Drizzle includes DEFAULT for every omitted task field.
  const types: Record<string, string> = {
    id: 'uuid primary key default gen_random_uuid()',
    task_number: 'integer not null',
    position: 'integer',
    metadata: 'jsonb',
    created_at: "timestamp default now() - interval '3 months'",
    mutation_version: 'integer not null default 1',
    deleted_at: 'timestamp',
  };
  const columns = getTableConfig(tasks).columns.map(
    ({ name }) => `"${name}" ${types[name] ?? 'text'}`
  );
  await client.exec(`
    CREATE TABLE creator_profiles (id text PRIMARY KEY, next_task_number int NOT NULL, updated_at timestamp);
    CREATE TABLE chat_conversations (id text PRIMARY KEY, creator_profile_id text, title text, session_id text, user_id text, created_at timestamp default now() - interval '3 months');
    CREATE TABLE discog_releases (id text, release_date timestamp, status text);
    CREATE TABLE release_task_catalog (slug text, useful_after_release boolean);
    CREATE TABLE tasks (${columns.join(',')});
    CREATE UNIQUE INDEX tasks_creator_task_number_unique ON tasks (creator_profile_id, task_number);
    CREATE UNIQUE INDEX tasks_conversation_unique ON tasks (conversation_id) WHERE conversation_id IS NOT NULL;
  `);
}, 30000);

it('persists both chats when the profile counter points at an occupied number', async () => {
  await client.exec(`
    INSERT INTO creator_profiles VALUES ('artist', 223);
    INSERT INTO tasks (creator_profile_id, task_number) VALUES ('artist', 223);
    INSERT INTO chat_conversations (id,creator_profile_id,title) VALUES ('one','artist','First'), ('two','artist','Second');
  `);

  const results = await Promise.all(
    ['one', 'two'].map(conversationId =>
      ensureChatWorkRecord({ creatorProfileId: 'artist', conversationId })
    )
  );
  expect(results.map(record => record?.created)).toEqual([true, true]);
  const { rows } = await client.query(
    "SELECT task_number FROM tasks WHERE creator_profile_id = 'artist' AND conversation_id IS NOT NULL ORDER BY task_number"
  );
  expect(rows).toEqual([{ task_number: 224 }, { task_number: 225 }]);
}, 30000);

it('excludes months-old auto-titled, check and agent chats from rows and counts', async () => {
  await client.exec(`
    INSERT INTO creator_profiles VALUES ('vale', 1);
    INSERT INTO chat_conversations (id, creator_profile_id, title, user_id) VALUES
      ('auto', 'vale', NULL, 'artist'),
      ('check', 'vale', 'Check the workspace', 'check-runner'),
      ('agent', 'vale', 'Review the schedule', 'assistant'),
      ('edited', 'vale', 'Edit the poster', 'artist'),
      ('queued', 'vale', 'Draft a note', 'assistant');
  `);
  const ensure = (conversationId: string) =>
    ensureChatWorkRecord({ creatorProfileId: 'vale', conversationId });
  for (const id of ['auto', 'check', 'agent', 'edited', 'queued']) {
    expect(await ensure(id)).toMatchObject({ created: true });
  }

  // Automatic titles update only the conversation. An explicit task edit
  // advances its version, and a queued agent has actually taken work.
  await client.exec(`
    UPDATE chat_conversations SET title = 'Plans for winter' WHERE id = 'auto' AND title IS NULL;
    UPDATE tasks SET title = 'Print the poster', mutation_version = 2 WHERE conversation_id = 'edited';
    UPDATE tasks SET agent_status = 'queued' WHERE conversation_id = 'queued';
  `);
  expect(await ensure('auto')).toMatchObject({ created: false });
  const visible = getTaskListWhereClause('vale', { status: 'todo' });
  const rows = await database
    .select({ id: tasks.conversationId })
    .from(tasks)
    .where(visible)
    .orderBy(tasks.conversationId);
  expect(rows).toEqual([{ id: 'edited' }, { id: 'queued' }]);
  expect(
    await database.select({ total: count() }).from(tasks).where(visible)
  ).toEqual([{ total: 2 }]);
  const stored = await client.query(`
    SELECT conversation_id, mutation_version FROM tasks
    WHERE creator_profile_id = 'vale' AND created_at < now() - interval '2 months'
    ORDER BY conversation_id
  `);
  expect(stored.rows).toEqual([
    { conversation_id: 'agent', mutation_version: 1 },
    { conversation_id: 'auto', mutation_version: 1 },
    { conversation_id: 'check', mutation_version: 1 },
    { conversation_id: 'edited', mutation_version: 2 },
    { conversation_id: 'queued', mutation_version: 1 },
  ]);
});

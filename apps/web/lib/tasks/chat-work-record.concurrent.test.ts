// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, expect, it, vi } from 'vitest';
import { tasks } from '@/lib/db/schema/tasks';
import { ensureChatWorkRecord } from './chat-work-record';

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

it('persists both chats when the profile counter points at an occupied number', async () => {
  // Drizzle includes DEFAULT for every omitted task field.
  const types: Record<string, string> = {
    id: 'uuid primary key default gen_random_uuid()',
    task_number: 'integer not null',
    position: 'integer',
    metadata: 'jsonb',
    deleted_at: 'timestamp',
  };
  const columns = getTableConfig(tasks).columns.map(
    ({ name }) => `"${name}" ${types[name] ?? 'text'}`
  );
  await client.exec(`
    CREATE TABLE creator_profiles (id text PRIMARY KEY, next_task_number int NOT NULL, updated_at timestamp);
    CREATE TABLE chat_conversations (id text PRIMARY KEY, creator_profile_id text, title text);
    CREATE TABLE tasks (${columns.join(',')});
    CREATE UNIQUE INDEX tasks_creator_task_number_unique ON tasks (creator_profile_id, task_number);
    CREATE UNIQUE INDEX tasks_conversation_unique ON tasks (conversation_id) WHERE conversation_id IS NOT NULL;
    INSERT INTO creator_profiles VALUES ('artist', 223);
    INSERT INTO tasks (creator_profile_id, task_number) VALUES ('artist', 223);
    INSERT INTO chat_conversations VALUES ('one','artist','First'), ('two','artist','Second');
  `);

  const results = await Promise.all(
    ['one', 'two'].map(conversationId =>
      ensureChatWorkRecord({ creatorProfileId: 'artist', conversationId })
    )
  );
  expect(results.map(record => record?.created)).toEqual([true, true]);
  const { rows } = await client.query(
    'SELECT task_number FROM tasks WHERE conversation_id IS NOT NULL ORDER BY task_number'
  );
  expect(rows).toEqual([{ task_number: 224 }, { task_number: 225 }]);
}, 30000);

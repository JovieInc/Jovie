// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { reserveTaskNumber, reserveTaskNumbers } from './task-reservation';

const client = new PGlite();
const database = drizzle(client);
vi.mock('@/lib/db', () => ({
  get db() {
    return database;
  },
}));

beforeAll(async () => {
  await client.exec(`
    CREATE TABLE creator_profiles (id text PRIMARY KEY, next_task_number int NOT NULL, updated_at timestamp);
    CREATE TABLE tasks (creator_profile_id text, task_number int, deleted_at timestamp);
    CREATE UNIQUE INDEX tasks_creator_task_number_unique ON tasks (creator_profile_id, task_number);
    INSERT INTO creator_profiles VALUES ('artist', 223), ('band', 1), ('other', 901);
    INSERT INTO tasks VALUES ('artist', 223, NULL), ('artist', 240, now()), ('other', 900, NULL), ('band', 1, NULL);
  `);
}, 30000);

afterAll(async () => {
  await client.close();
});

it('repairs the chat task counter past every occupied number for this profile', async () => {
  const number = await reserveTaskNumber('artist');
  await client.query('INSERT INTO tasks VALUES ($1, $2, NULL)', [
    'artist',
    number,
  ]);
  expect(number).toBe(241);
  expect(await reserveTaskNumber('artist')).toBe(242);
});

it('keeps reserved ranges disjoint even before their tasks are inserted', async () => {
  expect(await reserveTaskNumbers('band', 3)).toBe(2);
  expect(await reserveTaskNumber('band')).toBe(5);
});

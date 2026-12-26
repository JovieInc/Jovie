import type { PGlite } from '@electric-sql/pglite';
import { asc } from 'drizzle-orm';
import type { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { tasks } from '@/lib/db/schema/tasks';
import {
  LAUNCH_ONLY_TEMPLATE_TITLES,
  visibleTaskCondition,
} from './launch-task-visibility';

const h = {
  client: null as unknown as PGlite,
  db: null as unknown as ReturnType<typeof drizzle>,
};

const DAY_MS = 86_400_000;
const daysFromNow = (days: number) =>
  new Date(Date.now() + days * DAY_MS).toISOString();

beforeAll(async () => {
  const pglite = await import('@electric-sql/pglite');
  const orm = await import('drizzle-orm/pglite');
  h.client = new pglite.PGlite();
  h.db = orm.drizzle(h.client);
  await h.client.exec(`
    CREATE TABLE discog_releases (
      id text PRIMARY KEY,
      release_date timestamp,
      status text NOT NULL DEFAULT 'released'
    );
    CREATE TABLE release_task_catalog (
      slug text PRIMARY KEY,
      useful_after_release boolean NOT NULL DEFAULT false
    );
    CREATE TABLE chat_conversations (id text PRIMARY KEY, session_id text);
    CREATE TABLE tasks (
      conversation_id text,
      id text PRIMARY KEY,
      title text NOT NULL,
      release_id text,
      status text NOT NULL DEFAULT 'todo',
      agent_status text NOT NULL DEFAULT 'idle',
      started_at timestamp,
      completed_at timestamp,
      mutation_version integer NOT NULL DEFAULT 1,
      metadata jsonb
    );
  `);
  await h.client.query(
    `INSERT INTO discog_releases (id, release_date, status) VALUES
      ('years-ago', $3, 'released'),
      ('last-week', $1, 'released'),
      ('next-month', $2, 'scheduled'),
      ('no-date-released', NULL, 'released'),
      ('no-date-draft', NULL, 'draft')`,
    [daysFromNow(-7), daysFromNow(30), daysFromNow(-12 * 365)]
  );
  await h.client.exec(`
    INSERT INTO release_task_catalog (slug, useful_after_release) VALUES
      ('spotify-editorial-pitch', false),
      ('spotify-canvas', true);
  `);
});

afterAll(async () => {
  await h.client?.close();
});

async function insertTask(row: {
  id: string;
  title: string;
  releaseId: string | null;
  status?: string;
  startedAt?: string;
  mutationVersion?: number;
  agentStatus?: string;
  catalogSlug?: string;
}) {
  await h.client.query(
    `INSERT INTO tasks (id, title, release_id, status, started_at, mutation_version, agent_status, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      row.id,
      row.title,
      row.releaseId,
      row.status ?? 'todo',
      row.startedAt ?? null,
      row.mutationVersion ?? 1,
      row.agentStatus ?? 'idle',
      row.catalogSlug ? JSON.stringify({ catalogSlug: row.catalogSlug }) : null,
    ]
  );
}

async function visibleIds(): Promise<string[]> {
  const rows = await h.db
    .select({ id: tasks.id })
    .from(tasks)
    .where(visibleTaskCondition())
    .orderBy(asc(tasks.id));
  return rows.map(row => row.id);
}

const PITCH = 'Pitch to Spotify editorial (Spotify for Artists)';
const CANVAS = 'Upload Spotify Canvas video';

describe('visibleTaskCondition', () => {
  it('derives launch-only titles from the template marks', () => {
    expect(LAUNCH_ONLY_TEMPLATE_TITLES).toContain(PITCH);
    expect(LAUNCH_ONLY_TEMPLATE_TITLES).toContain(
      'Finalize cover artwork (3000×3000)'
    );
    expect(LAUNCH_ONLY_TEMPLATE_TITLES).not.toContain(CANVAS);
  });

  it('hides untouched launch work of released music and keeps the rest', async () => {
    await insertTask({
      id: 'a-old-pitch',
      title: PITCH,
      releaseId: 'years-ago',
    });
    await insertTask({
      id: 'b-old-canvas',
      title: CANVAS,
      releaseId: 'years-ago',
    });
    await insertTask({
      id: 'c-old-pitch-started',
      title: PITCH,
      releaseId: 'years-ago',
      status: 'in_progress',
      startedAt: daysFromNow(-20),
    });
    await insertTask({
      id: 'd-old-pitch-edited',
      title: PITCH,
      releaseId: 'years-ago',
      mutationVersion: 2,
    });
    await insertTask({
      id: 'e-old-pitch-done',
      title: PITCH,
      releaseId: 'years-ago',
      status: 'done',
    });
    await insertTask({
      id: 'f-old-agent-ran',
      title: 'Draft press release',
      releaseId: 'years-ago',
      agentStatus: 'completed',
    });
    await insertTask({
      id: 'g-last-week-pitch',
      title: PITCH,
      releaseId: 'last-week',
    });
    await insertTask({
      id: 'h-next-month-pitch',
      title: PITCH,
      releaseId: 'next-month',
    });
    await insertTask({
      id: 'i-no-date-released-pitch',
      title: PITCH,
      releaseId: 'no-date-released',
    });
    await insertTask({
      id: 'j-no-date-draft-pitch',
      title: PITCH,
      releaseId: 'no-date-draft',
    });
    await insertTask({
      id: 'k-old-catalog-pitch',
      title: 'Pitch Spotify editorial',
      releaseId: 'years-ago',
      catalogSlug: 'spotify-editorial-pitch',
    });
    await insertTask({
      id: 'l-old-catalog-canvas',
      title: 'Upload Spotify Canvas',
      releaseId: 'years-ago',
      catalogSlug: 'spotify-canvas',
    });
    await insertTask({ id: 'm-standalone', title: PITCH, releaseId: null });

    await h.client.exec(`
      INSERT INTO chat_conversations VALUES ('signup','anon'), ('regular',NULL);
      INSERT INTO tasks (id,title,conversation_id) VALUES
        ('n-interview','I want my own jov.ie.','signup'),
        ('o-chat','I want my own jov.ie.','regular');
    `);
    expect(await visibleIds()).toEqual([
      'b-old-canvas',
      'c-old-pitch-started',
      'd-old-pitch-edited',
      'e-old-pitch-done',
      'f-old-agent-ran',
      'h-next-month-pitch',
      'j-no-date-draft-pitch',
      'l-old-catalog-canvas',
      'm-standalone',
      'o-chat',
    ]);

    const [{ count }] = (
      await h.client.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM tasks'
      )
    ).rows;
    expect(count).toBe(15);
  });
});

it('hides only untouched chat records and reveals an edit on the next read', async () => {
  await h.client.exec(`
    INSERT INTO tasks (id, title, metadata, agent_status)
    VALUES ('question', 'What is next?', '{"source":"chat_conversation"}', 'idle'),
           ('draft', 'Draft a note', '{"source":"chat_conversation"}', 'drafting');
  `);
  expect(await visibleIds()).toContain('draft');
  expect(await visibleIds()).not.toContain('question');
  await h.client.exec(
    "UPDATE tasks SET mutation_version = 2 WHERE id = 'question'"
  );
  expect(await visibleIds()).toContain('question');
});

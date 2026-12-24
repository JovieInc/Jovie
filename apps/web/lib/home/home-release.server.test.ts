// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  createMigratedPglite,
  insertRow,
  type RaceDb,
} from '@/tests/helpers/ledger-race-pglite';

const holder = vi.hoisted(() => ({ db: null as unknown }));

vi.mock('@/lib/db', () => ({
  get db() {
    return holder.db;
  },
}));

import { loadHomeReleaseLead } from './home-release.server';

const NOW = new Date('2026-12-22T12:00:00.000Z');
const PROFILE = '00000000-0000-4000-8000-0000000000a1';
const OTHER_PROFILE = '00000000-0000-4000-8000-0000000000a2';

let client: PGlite;
let db: RaceDb;
let sequence = 0;

async function addRelease(values: Record<string, unknown>): Promise<string> {
  sequence += 1;
  const id = `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`;
  await insertRow(client, 'discog_releases', {
    id,
    creator_profile_id: PROFILE,
    title: `Release ${sequence}`,
    slug: `release-${sequence}`,
    release_type: 'single',
    status: 'released',
    ...values,
  });
  return id;
}

async function addTask(values: Record<string, unknown>): Promise<void> {
  sequence += 1;
  await insertRow(client, 'tasks', {
    task_number: sequence,
    creator_profile_id: PROFILE,
    status: 'in_progress',
    ...values,
  });
}

beforeAll(async () => {
  ({ client, db } = await createMigratedPglite());
  await client.exec("SET session_replication_role = 'replica'");
}, 120_000);

afterAll(async () => client?.close());

beforeEach(async () => {
  holder.db = db;
  await client.exec('DELETE FROM tasks; DELETE FROM discog_releases;');
});

describe('loadHomeReleaseLead', () => {
  it('leads with the soonest upcoming release and its first open artist task', async () => {
    await addRelease({ release_date: '2026-11-01', title: 'Already Out' });
    await addRelease({ release_date: '2027-03-01', title: 'Later' });
    const next = await addRelease({
      release_date: '2027-01-16',
      status: 'draft',
      title: 'First Frost',
    });
    await addTask({ release_id: next, title: 'Done', status: 'done' });
    await addTask({
      release_id: next,
      title: 'Jovie task',
      assignee_kind: 'jovie',
    });
    await addTask({
      release_id: next,
      title: 'Archived',
      archived_at: '2026-12-01',
    });
    await addTask({ release_id: next, title: 'Second', position: 2 });
    await addTask({ release_id: next, title: 'Approve pitch', position: 1 });

    const lead = await loadHomeReleaseLead(PROFILE, NOW);

    expect(lead.release).toMatchObject({
      id: next,
      title: 'First Frost',
      upcoming: true,
      nextStepTitle: 'Approve pitch',
    });
  });

  it('falls back to the newest release that is actually out', async () => {
    await addRelease({ release_date: '2026-06-01', title: 'Older' });
    await addRelease({ release_date: '2026-10-12', title: 'Newest' });
    await addRelease({ release_date: '2026-12-01', status: 'draft' });
    await addRelease({
      release_date: '2026-12-02',
      release_type: 'music_video',
    });
    await addRelease({ release_date: '2026-12-03', deleted_at: '2026-12-04' });
    await addRelease({
      release_date: '2026-12-05',
      creator_profile_id: OTHER_PROFILE,
    });

    const lead = await loadHomeReleaseLead(PROFILE, NOW);

    expect(lead.release).toMatchObject({ title: 'Newest', upcoming: false });
  });

  it('never calls an undated scheduled release the latest release', async () => {
    await addRelease({ release_date: null, status: 'scheduled' });

    expect(await loadHomeReleaseLead(PROFILE, NOW)).toEqual({
      availability: 'available',
      release: null,
    });
  });

  it('keeps the release when only its task read fails', async () => {
    await addRelease({ release_date: '2027-01-16', title: 'First Frost' });
    let reads = 0;
    holder.db = {
      select: (fields: never) => {
        reads += 1;
        if (reads > 1) throw new Error('tasks unavailable');
        return db.select(fields);
      },
    };

    expect((await loadHomeReleaseLead(PROFILE, NOW)).release).toMatchObject({
      title: 'First Frost',
      nextStepTitle: null,
    });
  });

  it('reports a failed read as unknown, not as no releases', async () => {
    holder.db = {
      select: () => {
        throw new Error('database unavailable');
      },
    };

    expect(await loadHomeReleaseLead(PROFILE, NOW)).toEqual({
      availability: 'unknown',
      release: null,
    });
  });
});

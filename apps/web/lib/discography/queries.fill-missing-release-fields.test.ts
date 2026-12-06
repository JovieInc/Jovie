// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const holder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('@/lib/db', () => ({
  get db() {
    return holder.db;
  },
  doesTableExist: vi.fn(),
}));

import { fillMissingReleaseFields } from './queries';

const owner = '00000000-0000-4000-8000-000000000001';
const stub = '00000000-0000-4000-8000-0000000000a1';
const kept = '00000000-0000-4000-8000-0000000000a2';
let client: PGlite;

beforeAll(async () => {
  client = new PGlite();
  holder.db = drizzle(client);
  // Only the columns the fill writes or filters on are needed here.
  await client.exec(`
    CREATE TABLE discog_releases (
      id uuid PRIMARY KEY,
      creator_profile_id uuid NOT NULL,
      release_date timestamp,
      label text,
      upc text,
      artwork_url text,
      metadata jsonb DEFAULT '{}',
      updated_at timestamp
    );
    INSERT INTO discog_releases (id, creator_profile_id, artwork_url, metadata)
      VALUES ('${stub}', '${owner}', '  ', NULL);
    INSERT INTO discog_releases
      (id, creator_profile_id, release_date, label, upc, artwork_url, metadata)
      VALUES ('${kept}', '${owner}', '2014-01-01', 'Own Label', '111',
        'https://own.jpg', '{"note":"artist"}');
  `);
});

afterAll(async () => {
  await client?.close();
});

const apple = {
  creatorProfileId: owner,
  releaseDate: new Date('2015-08-14T00:00:00Z'),
  artworkUrl: 'https://img/1000x1000.jpg',
  upc: '0859712345678',
  label: 'TALUS',
  metadata: { appleMusicAlbumId: '1031580711' },
};

async function read(id: string) {
  const { rows } = await client.query<Record<string, unknown>>(
    'SELECT release_date, label, upc, artwork_url, metadata FROM discog_releases WHERE id = $1',
    [id]
  );
  return rows[0];
}

describe('fillMissingReleaseFields', () => {
  it('fills empty fields, including blank artwork', async () => {
    await fillMissingReleaseFields({ ...apple, releaseId: stub });
    expect(await read(stub)).toMatchObject({
      label: 'TALUS',
      upc: '0859712345678',
      artwork_url: 'https://img/1000x1000.jpg',
      metadata: { appleMusicAlbumId: '1031580711' },
    });
    expect((await read(stub)).release_date).not.toBeNull();
  });

  it('keeps what the artist already set and merges metadata', async () => {
    await fillMissingReleaseFields({ ...apple, releaseId: kept });
    expect(await read(kept)).toMatchObject({
      label: 'Own Label',
      upc: '111',
      artwork_url: 'https://own.jpg',
      metadata: { note: 'artist', appleMusicAlbumId: '1031580711' },
    });
  });

  it("never writes another artist's row", async () => {
    await fillMissingReleaseFields({
      ...apple,
      creatorProfileId: '00000000-0000-4000-8000-000000000009',
      releaseId: kept,
      label: 'Other',
    });
    expect((await read(kept)).label).toBe('Own Label');
  });
});

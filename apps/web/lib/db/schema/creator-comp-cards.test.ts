// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const migration = readFileSync(
  join(__dirname, '../../../drizzle/migrations/0194_creator_comp_cards.sql'),
  'utf8'
);
const profileId = '00000000-0000-4000-8000-000000000001';
const fileUrl = 'https://example.test/comp-card.pdf';
const insert = `
  INSERT INTO creator_comp_cards (creator_profile_id, role, source, file_url)
  VALUES ($1, 'model', 'uploaded', $2)
  RETURNING version, photo_ids
`;

describe('comp card storage migration', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE TABLE creator_profiles (id uuid PRIMARY KEY);
      CREATE ROLE comp_card_visitor;
      CREATE FUNCTION can_manage_private_creator_profile(uuid) RETURNS boolean
        LANGUAGE sql AS 'SELECT false';
      CREATE FUNCTION is_system_rls_session() RETURNS boolean
        LANGUAGE sql AS 'SELECT false';
    `);
    await db.exec(migration);
  }, 30_000);

  afterAll(async () => db.close());

  it('stores one current card per profile and role and cascades profile deletion', async () => {
    await db.query('INSERT INTO creator_profiles (id) VALUES ($1)', [
      profileId,
    ]);
    const result = await db.query(insert, [profileId, fileUrl]);
    expect(result.rows).toEqual([{ version: 1, photo_ids: [] }]);
    await expect(db.query(insert, [profileId, fileUrl])).rejects.toMatchObject({
      code: '23505',
    });
    await expect(
      db.exec('UPDATE creator_comp_cards SET version = 0')
    ).rejects.toMatchObject({ code: '23514' });
    await db.query('DELETE FROM creator_profiles WHERE id = $1', [profileId]);
    expect((await db.query('SELECT id FROM creator_comp_cards')).rows).toEqual(
      []
    );
  });

  it('blocks access to the file URL and writes without a permitted session', async () => {
    await db.query('INSERT INTO creator_profiles (id) VALUES ($1)', [
      profileId,
    ]);
    await db.query(insert, [profileId, fileUrl]);
    await db.exec(
      'GRANT SELECT, INSERT ON creator_comp_cards TO comp_card_visitor'
    );
    await db.exec('SET ROLE comp_card_visitor');
    try {
      expect(
        (await db.query('SELECT file_url FROM creator_comp_cards')).rows
      ).toEqual([]);
      await expect(
        db.query(insert, [profileId, fileUrl])
      ).rejects.toMatchObject({
        code: '42501',
      });
    } finally {
      await db.exec('RESET ROLE');
    }
  });
});

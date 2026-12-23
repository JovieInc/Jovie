// @vitest-environment node
/**
 * Kit library schema (JOV-17677): the Drizzle tables match migration 0205 on
 * real Postgres (PGlite with every production migration), every kit row is
 * owned by and cascades from its creator profile, and the rollback restores
 * the version stack check.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { getTableName } from 'drizzle-orm';
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import {
  keptShotKitVersions,
  keptShots,
  kitArtboardRevisions,
  kitArtboards,
  kitElements,
  kitElementVersions,
  kitImportPurposeEnum,
  kitPins,
  kits,
} from './kit-library';

const TABLES: PgTable[] = [
  kits,
  kitElements,
  kitElementVersions,
  kitPins,
  keptShots,
  keptShotKitVersions,
  kitArtboards,
  kitArtboardRevisions,
];

const MIGRATIONS = path.join(process.cwd(), 'drizzle', 'migrations');

async function migratedClient() {
  const client = new PGlite();
  const journal = JSON.parse(
    readFileSync(path.join(MIGRATIONS, 'meta', '_journal.json'), 'utf8')
  ) as { entries: { tag: string }[] };
  for (const { tag } of journal.entries) {
    await client.exec(
      readFileSync(path.join(MIGRATIONS, `${tag}.sql`), 'utf8').replaceAll(
        '--> statement-breakpoint',
        ''
      )
    );
  }
  return client;
}

describe('kit library schema', () => {
  it('scopes every kit table to its creator through a cascading key', () => {
    for (const table of TABLES.filter(t => t !== kitArtboardRevisions)) {
      const config = getTableConfig(table);
      const owning = config.foreignKeys.filter(
        key =>
          key.onDelete === 'cascade' &&
          key
            .reference()
            .columns.some(column => column.name === 'creator_profile_id')
      );
      expect(owning.length, config.name).toBeGreaterThan(0);
    }
    const direct = getTableConfig(kits)
      .foreignKeys.map(key => key.reference())
      .find(ref => getTableName(ref.foreignTable) === 'creator_profiles');
    expect(direct?.columns.map(column => column.name)).toEqual([
      'creator_profile_id',
    ]);
    const [revisionOwner] = getTableConfig(
      kitArtboardRevisions
    ).foreignKeys.filter(
      key => getTableName(key.reference().foreignTable) === 'kit_artboards'
    );
    expect(revisionOwner?.onDelete).toBe('cascade');
  });

  it('keeps JOV-17677 import purposes separate from element types', () => {
    expect(kitImportPurposeEnum.enumValues).toEqual([
      'model',
      'outfit',
      'prop',
      'location',
      'style',
      'avoid',
    ]);
  });

  it('matches migration 0205 on Postgres and rolls back cleanly', async () => {
    const client = await migratedClient();
    try {
      for (const table of TABLES) {
        const config = getTableConfig(table);
        const columns = await client.query<{ column_name: string }>(
          `SELECT column_name FROM information_schema.columns WHERE table_name = $1`,
          [config.name]
        );
        expect(
          columns.rows.map(r => r.column_name).sort(),
          config.name
        ).toEqual(config.columns.map(c => c.name).sort());
      }
      const types = await client.query<{ value: string }>(
        `SELECT unnest(enum_range(NULL::library_entity_type))::text AS value`
      );
      expect(types.rows.map(r => r.value)).toEqual(
        expect.arrayContaining(['kit', 'kit_element', 'kept_shot'])
      );

      await client.exec(
        readFileSync(
          path.join(
            process.cwd(),
            'drizzle',
            'rollbacks',
            '0205_kit_library_artboards.down.sql'
          ),
          'utf8'
        )
      );
      const tables = await client.query<{ table_name: string }>(
        `SELECT table_name FROM information_schema.tables WHERE table_name LIKE 'kit%' OR table_name LIKE 'kept_shot%'`
      );
      expect(tables.rows).toEqual([]);
      const check = await client.query<{ def: string }>(
        `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'version_stacks_work_type_check'`
      );
      expect(check.rows[0]?.def).not.toContain('kept_shot');
    } finally {
      await client.close();
    }
  }, 240_000);
});

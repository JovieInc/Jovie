import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = join(
  process.cwd(),
  'drizzle/migrations/0188_work_version_stacks.sql'
);
const snapshotFile = join(
  process.cwd(),
  'drizzle/migrations/meta/0188_snapshot.json'
);
const journalFile = join(
  process.cwd(),
  'drizzle/migrations/meta/_journal.json'
);
const schemaModule = join(
  process.cwd(),
  'lib/db/schema/library-version-stacks.ts'
);
const drizzleConfig = join(process.cwd(), 'drizzle.config.ts');

const TABLES = [
  ['version_stacks', 'versionStacks'],
  ['asset_versions', 'assetVersions'],
  ['asset_version_events', 'assetVersionEvents'],
] as const;

/** SQL outside function bodies (`$$ ... $$`), where data writes would live. */
function topLevelStatements(sql: string) {
  return sql.replace(/\$\$[\s\S]*?\$\$/g, '$$ $$');
}

describe('work version stacks migration', () => {
  it('defines typed Drizzle schema and snapshot entries for each table', async () => {
    const schema = await readFile(schemaModule, 'utf8');
    const config = await readFile(drizzleConfig, 'utf8');
    expect(config).toContain("'./lib/db/schema/library-version-stacks.ts'");
    const snapshot = JSON.parse(await readFile(snapshotFile, 'utf8'));
    for (const [table, exportName] of TABLES) {
      expect(schema).toContain(`export const ${exportName} = pgTable(`);
      expect(schema).toContain(`'${table}'`);
      expect(snapshot.tables[`public.${table}`]).toBeDefined();
      expect(snapshot.tables[`public.${table}`].isRLSEnabled).toBe(true);
    }
  });

  it('is registered in the journal after its predecessor', async () => {
    const journal = JSON.parse(await readFile(journalFile, 'utf8'));
    const tags = journal.entries.map((entry: { tag: string }) => entry.tag);
    const at = tags.indexOf('0188_work_version_stacks');
    expect(at).toBeGreaterThan(0);
    expect(tags[at - 1]).toBe('0187_test_account_grants');
    const snapshot = JSON.parse(await readFile(snapshotFile, 'utf8'));
    const previous = JSON.parse(
      await readFile(
        join(process.cwd(), 'drizzle/migrations/meta/0187_snapshot.json'),
        'utf8'
      )
    );
    expect(snapshot.prevId).toBe(previous.id);
  });

  it('forces row-level security with owner, system and bridge policies', async () => {
    const sql = await readFile(migration, 'utf8');
    for (const [table] of TABLES) {
      expect(sql).toContain(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
      expect(sql).toContain(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
      expect(sql).toContain(`${table}_private_access`);
      expect(sql).toContain(`${table}_system_all`);
      expect(sql).toContain(`${table}_owner_bridge`);
    }
    expect(sql).toContain(
      'USING (can_manage_private_creator_profile(creator_profile_id))'
    );
  });

  it('keeps versions append-only and the master scoped to the stack', async () => {
    const sql = await readFile(migration, 'utf8');
    expect(sql).toContain('asset_versions_stack_version_unique');
    expect(sql).toContain('asset_versions_storage_key_unique');
    expect(sql).toContain('asset_versions_checksum_check');
    expect(sql).toContain('asset_version_immutable_guard');
    expect(sql).toContain('asset versions are append-only');
    expect(sql).toContain('asset version bytes are immutable');
    expect(sql).toContain('asset_version_parent_guard');
    expect(sql).toContain('version_stack_integrity_guard');
    expect(sql).toContain('version stack identity is immutable');
    expect(sql).toContain('master must be a top-level audio version');
    expect(sql).toContain('version_stacks_master_version_fk');
  });

  it('audits master changes in an immutable events table', async () => {
    const sql = await readFile(migration, 'utf8');
    expect(sql).toContain('asset_version_master_event');
    expect(sql).toContain("'master_marked'");
    expect(sql).toContain('current_app_user_uuid()');
    expect(sql).toContain('asset version master change actor is required');
    expect(sql).toContain('asset_version_event_immutable_guard');
    expect(sql).toContain('asset version events are immutable');
  });

  it('creates unique indexes before the composite keys that use them', async () => {
    const sql = await readFile(migration, 'utf8');
    for (const [uniqueIndex, foreignKey] of [
      ['version_stacks_profile_id_unique', 'asset_versions_stack_owner_fk'],
      ['asset_versions_stack_id_unique', 'version_stacks_master_version_fk'],
      ['asset_versions_stack_id_unique', 'asset_versions_parent_same_stack_fk'],
    ]) {
      const indexAt = sql.indexOf(
        `CREATE UNIQUE INDEX IF NOT EXISTS "${uniqueIndex}"`
      );
      const keyAt = sql.indexOf(`"${foreignKey}"`);
      expect(indexAt).toBeGreaterThan(-1);
      expect(keyAt).toBeGreaterThan(indexAt);
    }
  });

  it('is additive only and idempotent', async () => {
    const sql = await readFile(migration, 'utf8');
    const statements = topLevelStatements(sql);
    expect(statements).not.toMatch(/^\s*UPDATE\s/im);
    expect(statements).not.toMatch(/^\s*INSERT\s/im);
    expect(statements).not.toMatch(/^\s*DELETE\s/im);
    expect(statements).not.toMatch(/\bDROP\s+(TABLE|COLUMN|TYPE)\b/i);
    expect(statements).not.toMatch(/CONCURRENTLY/i);
    const altered = [...statements.matchAll(/ALTER TABLE "([a-z_]+)"/g)].map(
      match => match[1]
    );
    for (const table of altered) {
      expect(TABLES.map(([name]) => name)).toContain(table);
    }
    expect(statements).not.toMatch(/CREATE TABLE "(?!.*IF NOT EXISTS)/);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS "version_stacks"/);
    expect(sql).not.toMatch(/CREATE (UNIQUE )?INDEX "(?!IF NOT EXISTS)/);
  });
});

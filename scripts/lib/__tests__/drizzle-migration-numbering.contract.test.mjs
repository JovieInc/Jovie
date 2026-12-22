import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  journalTags,
  renumberGeneratedMigration,
} from '../drizzle-migration-numbering.mjs';

const MIGRATIONS = 'apps/web/drizzle/migrations';

function workspace() {
  const root = mkdtempSync(join(tmpdir(), 'jovie-drizzle-generate-'));
  const web = join(root, 'apps/web');
  mkdirSync(web, { recursive: true });
  cpSync(
    resolve('scripts/drizzle-generate.mjs'),
    join(root, 'scripts/drizzle-generate.mjs')
  );
  cpSync(resolve('scripts/lib'), join(root, 'scripts/lib'), {
    recursive: true,
    filter: source => !source.endsWith('__tests__'),
  });
  symlinkSync(resolve('apps/web/node_modules'), join(web, 'node_modules'));
  writeFileSync(
    join(web, 'drizzle.config.ts'),
    "export default { schema: './schema.ts', out: './drizzle/migrations', dialect: 'postgresql' };\n"
  );
  const setColumns = names =>
    writeFileSync(
      join(web, 'schema.ts'),
      `import { pgTable, text } from 'drizzle-orm/pg-core';\nexport const probe = pgTable('probe', { ${names.map(name => `${name}: text('${name}')`).join(', ')} });\n`
    );
  const generate = name => {
    const result = spawnSync(
      process.execPath,
      ['scripts/drizzle-generate.mjs', '--name', name],
      { cwd: root, encoding: 'utf8' }
    );
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    return result.stdout;
  };
  const sql = tag => readFileSync(join(root, MIGRATIONS, `${tag}.sql`), 'utf8');
  const snapshots = () =>
    readdirSync(join(root, MIGRATIONS, 'meta'))
      .filter(name => name.endsWith('_snapshot.json'))
      .sort();
  return { root, setColumns, generate, sql, snapshots };
}

test('generate below existing numbers keeps the new snapshot and the next diff', () => {
  const { root, setColumns, generate, sql, snapshots } = workspace();
  try {
    const meta = join(root, MIGRATIONS, 'meta');
    mkdirSync(meta, { recursive: true });
    writeFileSync(
      join(meta, '_journal.json'),
      JSON.stringify({ version: '7', dialect: 'postgresql', entries: [] })
    );
    setColumns(['a']);
    generate('base');
    const base = readFileSync(join(meta, '0000_snapshot.json'), 'utf8');
    const journal = JSON.parse(
      readFileSync(join(meta, '_journal.json'), 'utf8')
    );
    rmSync(join(meta, '0000_snapshot.json'));
    rmSync(join(root, MIGRATIONS, '0000_base.sql'));
    journal.entries[0].tag = '0204_base';
    writeFileSync(join(meta, '_journal.json'), JSON.stringify(journal));
    writeFileSync(join(root, MIGRATIONS, '0204_base.sql'), 'SELECT 1;\n');
    let prevId = JSON.parse(base).prevId;
    for (const number of ['0187', '0188', '0204']) {
      const id = randomUUID();
      writeFileSync(
        join(meta, `${number}_snapshot.json`),
        JSON.stringify({ ...JSON.parse(base), id, prevId })
      );
      prevId = id;
    }

    setColumns(['a', 'b']);
    generate('first');
    assert.deepEqual(journalTags(root), ['0204_base', '0205_first']);
    assert.match(sql('0205_first'), /ADD COLUMN "b"/);
    assert.equal(existsSync(join(root, MIGRATIONS, '0001_first.sql')), false);
    assert.deepEqual(snapshots(), [
      '0188_snapshot.json',
      '0204_snapshot.json',
      '0205_snapshot.json',
    ]);
    assert.ok(
      JSON.parse(readFileSync(join(meta, '0205_snapshot.json'), 'utf8')).tables[
        'public.probe'
      ].columns.b
    );

    setColumns(['a', 'b', 'c']);
    generate('second');
    assert.match(sql('0206_second'), /ADD COLUMN "c"/);
    assert.doesNotMatch(sql('0206_second'), /"b"/);

    assert.match(generate('nothing'), /No schema changes/);
    assert.deepEqual(journalTags(root), [
      '0204_base',
      '0205_first',
      '0206_second',
    ]);
    assert.equal(renumberGeneratedMigration(root, journalTags(root)), null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// @queue-drift-baseline {"baseline":"apps/web/lib/contacts/people-side-lists.baseline.json","semantic":"shrink-only","id":"people-side-lists","check":"apps/web/tests/unit/contacts/people-side-list-ratchet.test.ts"}
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  isPeopleSideListScanPath,
  PEOPLE_SIDE_LIST_SCAN_ROOTS,
  tablesWithEmailColumns,
  writesPeopleToExternalList,
} from '@/lib/contacts/people-side-lists';
import baseline from '@/lib/contacts/people-side-lists.baseline.json';

const repoRoot = join(__dirname, '../../../../..');
const CANONICAL_TABLES = new Set(['contacts']);
const DETECTOR = 'apps/web/lib/contacts/people-side-lists.ts';
const SCHEMA_SOURCES = ['apps/web/lib/db/schema/', 'apps/web/drizzle/'];

function scan() {
  const tables = new Set<string>();
  const external = new Set<string>();
  for (const root of PEOPLE_SIDE_LIST_SCAN_ROOTS) {
    const abs = join(repoRoot, root);
    let files: string[];
    try {
      files = statSync(abs).isDirectory()
        ? readdirSync(abs, { recursive: true }).map(f => join(abs, String(f)))
        : [abs];
    } catch {
      continue;
    }
    for (const file of files) {
      const path = relative(repoRoot, file);
      if (
        path === DETECTOR ||
        !isPeopleSideListScanPath(path) ||
        !statSync(file).isFile()
      )
        continue;
      const source = readFileSync(file, 'utf8');
      if (SCHEMA_SOURCES.some(prefix => path.startsWith(prefix))) {
        for (const table of tablesWithEmailColumns(source))
          if (!CANONICAL_TABLES.has(table)) tables.add(table);
      }
      if (writesPeopleToExternalList(source)) external.add(path);
    }
  }
  return { tables, external };
}

describe('people side-list ratchet (JOV-17532)', () => {
  const found = scan();

  it('flags no new side list of people outside contacts', () => {
    const newTables = [...found.tables].filter(
      table => !baseline.tablesWithEmail.includes(table)
    );
    const newExternal = [...found.external].filter(
      path => !Object.hasOwn(baseline.externalPeopleLists, path)
    );
    expect(
      { newTables, newExternal },
      'Write sourced people to contacts through upsertSourcedPeople with purpose and source tags (canon/sources-of-truth.json domain "people"), not a new table or outside list.'
    ).toEqual({ newTables: [], newExternal: [] });
  });

  it('detects the patterns it guards', () => {
    expect(
      tablesWithEmailColumns(
        "export const x = pgTable('prospect_list', { email: text('email') });"
      )
    ).toEqual(['prospect_list']);
    expect(
      tablesWithEmailColumns(
        "export const y = pgTable('releases', { title: text('title') });"
      )
    ).toEqual([]);
    expect(
      writesPeopleToExternalList('Push the founders we found to Airtable')
    ).toBe(true);
    expect(writesPeopleToExternalList('Sync release dates to Airtable')).toBe(
      false
    );
  });
});

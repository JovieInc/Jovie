// drizzle-kit numbers a new migration by journal length, which trails the
// highest migration number on main. Left alone, the new snapshot sorts below
// older ones, so pruning deletes it and the next generate diffs against a
// stale schema (JOV-17838).

import { readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DRIZZLE_META_DIR } from './drizzle-snapshot-retention.mjs';

const MIGRATIONS_DIR = 'apps/web/drizzle/migrations';
const JOURNAL = `${DRIZZLE_META_DIR}/_journal.json`;
const PREFIX = /^\d+(?=_)/;

const numberOf = name => Number.parseInt(PREFIX.exec(name)?.[0] ?? '-1', 10);

/** @param {string} root @returns {string[]} migration tags in journal order */
export function journalTags(root) {
  return JSON.parse(readFileSync(join(root, JOURNAL), 'utf8')).entries.map(
    entry => entry.tag
  );
}

/**
 * Move a just-generated migration to one past the highest existing number:
 * its SQL, its snapshot and its journal tag together.
 *
 * @param {string} root
 * @param {string[]} tagsBefore journal tags from before generate ran
 * @returns {{ from: string, to: string } | null}
 */
export function renumberGeneratedMigration(root, tagsBefore) {
  const journal = JSON.parse(readFileSync(join(root, JOURNAL), 'utf8'));
  const entry = journal.entries.at(-1);
  if (!entry || tagsBefore.includes(entry.tag)) return null;
  const from = entry.tag;
  const existing = [
    ...tagsBefore,
    ...readdirSync(join(root, MIGRATIONS_DIR)).filter(
      name => name.endsWith('.sql') && name !== `${from}.sql`
    ),
  ];
  const highest = Math.max(-1, ...existing.map(numberOf));
  if (numberOf(from) > highest) return null;

  const next = String(highest + 1).padStart(4, '0');
  const to = from.replace(PREFIX, next);
  const snapshot = prefix =>
    join(root, DRIZZLE_META_DIR, `${prefix}_snapshot.json`);
  renameSync(
    join(root, MIGRATIONS_DIR, `${from}.sql`),
    join(root, MIGRATIONS_DIR, `${to}.sql`)
  );
  renameSync(snapshot(PREFIX.exec(from)?.[0]), snapshot(next));
  entry.tag = to;
  writeFileSync(join(root, JOURNAL), JSON.stringify(journal, null, 2));
  return { from, to };
}

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compare,
  countSource,
  parseNulDelimited,
  scanFiles,
} from './table-chip-ratchet.mjs';

test('counts legacy components, aliases and inline pills in table renderers', () => {
  assert.equal(
    countSource(
      'apps/web/components/ArtistTable/columns.tsx',
      `import { Badge as Status } from '@jovie/ui';
      export const cells = <>
        <Status>Ready</Status>
        <LegacyPill />
        <span className={cn('rounded-full px-2', isReady && 'bg-surface-1')}>New</span>
        <StackableBadgeGroup items={items} />
        <DspBadge provider="spotify" />
        <span className="size-2 rounded-full bg-current" />
      </>;`
    ),
    3
  );
});

test('scopes inline table findings to the table subtree on mixed pages', () => {
  assert.equal(
    countSource(
      'apps/web/app/example/page.tsx',
      `export const page = <>
        <StatusBadge />
        <table><tbody><tr><td><StatusBadge /></td></tr></tbody></table>
      </>;`
    ),
    1
  );
});

test('spent allowance cannot move to another file or hide a local increase', () => {
  assert.deepEqual(compare({ new: 1, kept: 3 }, { old: 4, kept: 2 }), {
    violations: [
      ['new', 1],
      ['kept', 3],
    ],
    shrinkable: [['old', 4]],
  });
});

test('scans a late violating source after a tracked-file list exceeds 1 MiB', async () => {
  const filler = Array.from(
    { length: 13_000 },
    (_, index) =>
      `apps/web/notes/${String(index).padStart(5, '0')}-${'x'.repeat(64)}.md`
  );
  const violation = 'apps/web/components/InventoryTable/InventoryTable.tsx';
  const output = Buffer.from(`${[...filler, violation].join('\0')}\0`);
  assert.ok(output.byteLength > 1024 * 1024);

  async function* chunks() {
    const firstDelimiter = output.indexOf(0);
    yield output.subarray(0, firstDelimiter);
    yield output.subarray(firstDelimiter, firstDelimiter + 1);
    for (
      let offset = firstDelimiter + 1;
      offset < output.length;
      offset += 8191
    ) {
      yield output.subarray(offset, offset + 8191);
    }
  }

  const source =
    '<table><tbody><tr><td><span className="rounded-full bg-surface-1 px-2">Legacy</span></td></tr></tbody></table>';
  const found = await scanFiles(parseNulDelimited(chunks()), file =>
    file === violation ? source : ''
  );

  assert.deepEqual(compare(found, {}), {
    violations: [[violation, 1]],
    shrinkable: [],
  });
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compare,
  countSource,
  listTrackedWebFiles,
  WEB_INVENTORY_MAX_BUFFER,
} from './table-chip-ratchet.mjs';

test('allows the tracked web inventory to exceed Node’s default buffer', () => {
  const inventory = `${'apps/web/components/Component.tsx\0'.repeat(60_000)}`;
  let options;
  const files = listTrackedWebFiles((_command, _args, receivedOptions) => {
    options = receivedOptions;
    return inventory;
  });
  assert.equal(files.length, 60_001);
  assert.equal(options.maxBuffer, WEB_INVENTORY_MAX_BUFFER);
  assert.ok(options.maxBuffer > Buffer.byteLength(inventory));
});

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

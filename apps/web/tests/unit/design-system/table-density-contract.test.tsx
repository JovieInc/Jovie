import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { buildAudienceMemberColumns } from '@/components/features/dashboard/organisms/dashboard-audience-table/table-config';
import { UnifiedTable } from '@/components/organisms/table/organisms/UnifiedTable';
import { UnifiedTableSkeleton } from '@/components/organisms/table/organisms/UnifiedTableSkeleton';
import { TABLE_CANONICAL_ROW_MODE } from '@/components/organisms/table/table.styles';
import type { ColumnDef } from '@/lib/tanstack-table';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = join(__dirname, '..', '..', '..');

const NON_CANONICAL_MODE_PATTERN =
  /(?:\browMode\s*=\s*\{?|\b[A-Z_]+_ROW_MODE\s*=\s*|\btableRowModeStyle\()\s*(['"])(dense|list|two-line|description|controls)\1/g;
const HELD_MODE_SITES = [
  "app/app/(shell)/profiles/ProfilesWorkspace.tsx:rowMode='dense'",
  "components/features/admin/contacts-table/AdminContactsTable.tsx:rowMode='dense'",
  "components/features/dashboard/organisms/contacts-table/ContactsTable.tsx:rowMode='list'",
  "components/features/dashboard/organisms/release-provider-matrix/ReleaseProviderMatrix.tsx:rowMode='dense'",
  "components/features/views/DashboardsTable.tsx:rowMode='dense'",
  "components/features/views/ViewTable.tsx:rowMode='dense'",
] as const;

function walk(dir: string, out: string[]) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const { name } = entry;
    const full = join(dir, name);
    if (entry.isDirectory()) {
      if (name === 'node_modules' || name === '__tests__') continue;
      walk(full, out);
    } else if (
      entry.isFile() &&
      /\.tsx?$/.test(name) &&
      !/\.(test|stories|states\.stories|spec)\.tsx?$/.test(name)
    ) {
      out.push(full);
    }
  }
}

function nonCanonicalModeSites(): string[] {
  const files: string[] = [];
  walk(join(WEB_ROOT, 'app'), files);
  walk(join(WEB_ROOT, 'components'), files);
  const hits: string[] = [];
  for (const file of files) {
    const rel = relative(WEB_ROOT, file).replaceAll('\\', '/');
    const matches = readFileSync(file, 'utf8').match(
      NON_CANONICAL_MODE_PATTERN
    );
    if (matches) hits.push(...matches.map(match => `${rel}:${match}`));
  }
  return hits.sort();
}

describe('table density contract', () => {
  it('reserves exactly the loaded 40px row height in the skeleton', () => {
    interface Row {
      readonly id: string;
      readonly name: string;
    }
    const columns: ColumnDef<Row, unknown>[] = [
      { accessorKey: 'name', header: 'Name' },
    ];
    const loaded = render(
      <UnifiedTable
        data={[{ id: '1', name: 'A' }]}
        columns={columns}
        getRowId={r => r.id}
        isLoading={false}
        rowMode='list'
        enableVirtualization={false}
      />
    );
    const loading = render(
      <UnifiedTableSkeleton
        columns={columns}
        rowMode={TABLE_CANONICAL_ROW_MODE}
      />
    );
    for (const { container } of [loaded, loading]) {
      const table = container.querySelector('table');
      expect(table?.style.getPropertyValue('--table-row-height')).toBe('40px');
      expect(table?.style.getPropertyValue('--table-cell-content-height')).toBe(
        '32px'
      );
    }
    expect(loading.container.querySelector('tbody tr')).toHaveStyle({
      height: '40px',
    });
    expect(TABLE_CANONICAL_ROW_MODE).toBe('compact');
  });

  it('adds no consumers of a legacy row-mode name and removes stale holds', () => {
    const sites = nonCanonicalModeSites();
    expect(sites, sites.join('\n')).toEqual([...HELD_MODE_SITES].sort());
  });

  it('Audience has no row-number column and hides empty Alerts/Action', () => {
    const columns = buildAudienceMemberColumns('members');
    const ids = columns.map(c => (c as { id?: string }).id);
    expect(ids).not.toContain('index');
    expect(ids).not.toContain('rowNumber');
    for (const id of ['alerts', 'action']) {
      const col = columns.find(c => (c as { id?: string }).id === id);
      expect(col?.meta?.hideWhenEmpty, id).toBe(true);
    }
    const select = readFileSync(
      join(
        WEB_ROOT,
        'components/features/dashboard/organisms/dashboard-audience-table/utils/column-renderers.tsx'
      ),
      'utf8'
    );
    expect(select).not.toContain('rowNumber');
  });
});

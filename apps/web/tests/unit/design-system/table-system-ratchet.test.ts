import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * One table system ratchet.
 *
 * Every app table renders through `components/organisms/table` (UnifiedTable,
 * its row modes, and its cells) so density, keyboard, selection, skeletons,
 * and virtualization behave the same everywhere. This ratchet fails when a
 * file outside that owner hand-rolls `<table>` markup, builds a table from
 * divs with ARIA table roles (`role="table"`, `"grid"`, `"treegrid"`,
 * `"columnheader"`, `"rowheader"`; seeded break s09b, prod audit 2026-11-28),
 * or when a table passes a pixel `rowHeight` instead of a named `rowMode`,
 * unless the file is already listed in table-system.baseline.json. Counts may
 * only go down.
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
// tests/unit/design-system → apps/web
const WEB_ROOT = join(__dirname, '..', '..', '..');
const SCAN_DIRS = ['components', 'app'].map(d => join(WEB_ROOT, d));
const TABLE_OWNER = join('components', 'organisms', 'table') + sep;
const BASELINE_PATH = join(__dirname, 'table-system.baseline.json');

export const RAW_TABLE = /<table[\s>]/g;
export const RAW_ROW_HEIGHT = /\browHeight=\{\d+\}/g;
// A div table: the ARIA container or header roles, in any JSX quoting.
export const RAW_TABLE_ROLE =
  /\brole=(?:\{\s*)?(['"`])(?:table|grid|treegrid|columnheader|rowheader)\1/g;
const TABLE_FILE = /Table/;

type Counts = Record<string, number>;

/** Seeded break s09b: a revenue table built from a div grid. */
export const SEED_S09B = `type Row = { id: string; title: string; revenue: string };

export function RevenueByReleaseGrid({ rows }: { readonly rows: Row[] }) {
  return (
    <div role='table' aria-label='Revenue by release' className='grid'>
      <div role='row' className='grid h-[44px] grid-cols-2 border-b border-subtle'>
        <div role='columnheader' className='text-xs text-tertiary-token'>Release</div>
        <div className='text-xs text-tertiary-token'>Revenue</div>
      </div>
      {rows.map(row => (
        <div key={row.id} role='row' className='grid h-[44px] grid-cols-2'>
          <div role='cell'>{row.title}</div>
          <div role='cell'>{row.revenue}</div>
        </div>
      ))}
    </div>
  );
}
`;

function walk(dir: string, out: string[]): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === 'node_modules' || entry === '.next' || entry === 'fixtures')
        continue;
      walk(full, out);
    } else if (
      entry.endsWith('.tsx') &&
      !/\.(test|stories)\.tsx$/.test(entry)
    ) {
      out.push(full);
    }
  }
}

export function scanTableSystem(): {
  rawTable: Counts;
  rawTableRole: Counts;
  rawRowHeight: Counts;
} {
  const files: string[] = [];
  for (const dir of SCAN_DIRS) walk(dir, files);
  const rawTable: Counts = {};
  const rawTableRole: Counts = {};
  const rawRowHeight: Counts = {};
  for (const file of files) {
    const rel = relative(WEB_ROOT, file);
    if (rel.startsWith(TABLE_OWNER)) continue;
    const source = readFileSync(file, 'utf8');
    const tables = source.match(RAW_TABLE)?.length ?? 0;
    if (tables > 0) rawTable[rel] = tables;
    const roles = source.match(RAW_TABLE_ROLE)?.length ?? 0;
    if (roles > 0) rawTableRole[rel] = roles;
    if (TABLE_FILE.test(source)) {
      const heights = source.match(RAW_ROW_HEIGHT)?.length ?? 0;
      if (heights > 0) rawRowHeight[rel] = heights;
    }
  }
  return { rawTable, rawTableRole, rawRowHeight };
}

function overBaseline(current: Counts, baseline: Counts): string[] {
  return Object.entries(current)
    .filter(([file, count]) => count > (baseline[file] ?? 0))
    .map(([file, count]) => `${file} (${count} > ${baseline[file] ?? 0})`);
}

function staleBaseline(current: Counts, baseline: Counts): string[] {
  return Object.entries(baseline)
    .filter(([file, count]) => (current[file] ?? 0) < count)
    .map(([file, count]) => `${file} (${current[file] ?? 0} < ${count})`);
}

describe('one table system ratchet', () => {
  const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as {
    rawTable: Counts;
    rawTableRole: Counts;
    rawRowHeight: Counts;
  };
  const current = scanTableSystem();

  it('detects hand-rolled tables and pixel row heights', () => {
    expect('<table className="w-full">'.match(RAW_TABLE)).toHaveLength(1);
    expect('<UnifiedTable rowMode="dense" />'.match(RAW_TABLE)).toBeNull();
    expect(
      '<UnifiedTable rowHeight={44} />'.match(RAW_ROW_HEIGHT)
    ).toHaveLength(1);
    expect(
      '<UnifiedTable rowHeight={TABLE_ROW_HEIGHTS.STANDARD} />'.match(
        RAW_ROW_HEIGHT
      )
    ).toBeNull();
  });

  it('adds no hand-rolled <table> outside components/organisms/table', () => {
    expect(
      overBaseline(current.rawTable, baseline.rawTable),
      'Render app tables with UnifiedTable from @/components/organisms/table.'
    ).toEqual([]);
  });

  it('detects div tables built from ARIA table roles', () => {
    expect(SEED_S09B.match(RAW_TABLE_ROLE)).toHaveLength(2);
    expect(
      [
        '<div role="grid">',
        "<div role={'treegrid'}>",
        '<span role={`rowheader`} />',
      ]
        .join('\n')
        .match(RAW_TABLE_ROLE)
    ).toHaveLength(3);
    expect(
      "<div role='listbox'><div role='option' /></div>".match(RAW_TABLE_ROLE)
    ).toBeNull();
    expect('<div role="tablist" />'.match(RAW_TABLE_ROLE)).toBeNull();
  });

  it('adds no div table outside components/organisms/table', () => {
    expect(
      overBaseline(current.rawTableRole, baseline.rawTableRole),
      'Render app tables with UnifiedTable from @/components/organisms/table, not a div grid with table roles.'
    ).toEqual([]);
  });

  it('seed s09b (div-grid revenue table) would exceed the baseline', () => {
    const file = 'components/features/dashboard/RevenueByReleaseGrid.tsx';
    const seeded = {
      ...current.rawTableRole,
      [file]: SEED_S09B.match(RAW_TABLE_ROLE)?.length ?? 0,
    };
    expect(overBaseline(seeded, baseline.rawTableRole)).toEqual([
      `${file} (2 > 0)`,
    ]);
  });

  it('adds no pixel rowHeight; tables pick a named rowMode', () => {
    expect(
      overBaseline(current.rawRowHeight, baseline.rawRowHeight),
      "Use rowMode='dense' (32px) — the sole TABLE_ROW_MODES entry (DRI-21)."
    ).toEqual([]);
  });

  it('lowers the baseline in the same PR that migrates a table', () => {
    expect(staleBaseline(current.rawTable, baseline.rawTable)).toEqual([]);
    expect(staleBaseline(current.rawTableRole, baseline.rawTableRole)).toEqual(
      []
    );
    expect(staleBaseline(current.rawRowHeight, baseline.rawRowHeight)).toEqual(
      []
    );
  });
});

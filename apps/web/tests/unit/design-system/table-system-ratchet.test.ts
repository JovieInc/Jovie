// @queue-drift-baseline {"baseline":"apps/web/tests/unit/design-system/table-system.baseline.json","semantic":"exact-match","reason":"Not migrated: table-system-ratchet.test.ts fails on a stale entry (staleBaseline must be empty). Can fail a combined head."}
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  type Baseline,
  type Counts,
  inspectSource,
  scanTableSystem,
  type Violation,
} from './table-system-scanner';

const BASELINE_PATH = new URL('./table-system.baseline.json', import.meta.url);
const HOOK_FIXTURE = readFileSync(
  new URL('./table-system-hook.fixture.txt', import.meta.url),
  'utf8'
);

function overBaseline(current: Counts, baseline: Counts): string[] {
  return Object.entries(current)
    .filter(([file, count]) => count > (baseline[file] ?? 0))
    .map(([file, count]) => `${file} (${count} > ${baseline[file] ?? 0})`);
}

describe('one table system ratchet', () => {
  const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as Baseline;
  const current = scanTableSystem();

  it.each([
    ['rawTable', 'const Table = () => <table><tbody /></table>;'],
    ['tableHook', HOOK_FIXTURE],
    ['customGrid', "const Grid = () => <div role={'grid'} />;"],
    ['rawRowHeight', 'const Grid = () => <UnifiedTable rowHeight={ 44 } />;'],
  ] as const)('flags a new %s fixture against the baseline', (kind, source) => {
    const file = 'components/Bespoke.tsx';
    const counts = inspectSource(file, source);
    expect(overBaseline({ [file]: counts[kind] }, baseline[kind])).toEqual([
      `${file} (1 > 0)`,
    ]);
  });

  it('accepts canonical tables, ordinary CSS grids, and non-code references', () => {
    const fixture = `
      // An explanatory comment can refer to <table>.
      const selector = 'table, [role="grid"]';
      const markup = '<table><tbody/></table>';
      const Grid = () => <div className="grid"><UnifiedTable rowMode="dense" /></div>;
    `;
    expect(inspectSource('components/Canonical.tsx', fixture)).toEqual({
      rawTable: 0,
      tableHook: 0,
      customGrid: 0,
      rawRowHeight: 0,
    });
  });

  it.each(Object.keys(current) as Violation[])(
    'adds no %s outside the canonical table',
    kind => {
      expect(
        overBaseline(current[kind], baseline[kind]),
        'Use the canonical table in @/components/organisms/table and a named rowMode.'
      ).toEqual([]);
    }
  );

  it.each(Object.keys(current) as Violation[])(
    'removes stale %s exceptions in the same PR as the migration',
    kind => {
      expect(overBaseline(baseline[kind], current[kind])).toEqual([]);
    }
  );
});

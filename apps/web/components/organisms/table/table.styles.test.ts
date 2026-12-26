import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  alignment,
  columnWidths,
  contextualAction,
  presets,
  resolveTableRowHeightPx,
  rowState,
  selection,
  TABLE_CANONICAL_ROW_MODE,
  TABLE_ROW_MODES,
  tableAlignment,
  tableRowModeStyle,
} from './table.styles';

const TABLE_STYLE_SOURCE = readFileSync(
  join(process.cwd(), 'components/organisms/table/table.styles.ts'),
  'utf8'
);
const SORTABLE_HEADER_BUTTON_SOURCE = readFileSync(
  join(process.cwd(), 'components/organisms/table/SortableHeaderButton.tsx'),
  'utf8'
);
const SHELL_LIST_ROW_SOURCE = readFileSync(
  join(process.cwd(), 'components/organisms/table/atoms/ShellListRowFrame.tsx'),
  'utf8'
);
const TABLE_CELL_SOURCE = readFileSync(
  join(process.cwd(), 'components/organisms/table/atoms/TableCell.tsx'),
  'utf8'
);
const TABLE_HEADER_CELL_SOURCE = readFileSync(
  join(process.cwd(), 'components/organisms/table/atoms/TableHeaderCell.tsx'),
  'utf8'
);
const TABLE_HEADER_ROW_SOURCE = readFileSync(
  join(
    process.cwd(),
    'components/organisms/table/molecules/TableHeaderRow.tsx'
  ),
  'utf8'
);
const MOLECULE_TABLE_HEADER_CELL_SOURCE = readFileSync(
  join(
    process.cwd(),
    'components/organisms/table/molecules/TableHeaderCell.tsx'
  ),
  'utf8'
);
const UNIFIED_TABLE_HEADER_SOURCE = readFileSync(
  join(
    process.cwd(),
    'components/organisms/table/organisms/UnifiedTableHeader.tsx'
  ),
  'utf8'
);
const VIRTUALIZED_TABLE_ROW_SOURCE = readFileSync(
  join(
    process.cwd(),
    'components/organisms/table/organisms/VirtualizedTableRow.tsx'
  ),
  'utf8'
);
const SKELETON_CELL_SOURCE = readFileSync(
  join(process.cwd(), 'components/organisms/table/atoms/SkeletonCell.tsx'),
  'utf8'
);

const sharedTableSource = [
  TABLE_STYLE_SOURCE,
  SORTABLE_HEADER_BUTTON_SOURCE,
  SHELL_LIST_ROW_SOURCE,
  TABLE_CELL_SOURCE,
  TABLE_HEADER_CELL_SOURCE,
  TABLE_HEADER_ROW_SOURCE,
  MOLECULE_TABLE_HEADER_CELL_SOURCE,
  UNIFIED_TABLE_HEADER_SOURCE,
  VIRTUALIZED_TABLE_ROW_SOURCE,
  SKELETON_CELL_SOURCE,
  ...[
    'atoms/TableCheckboxCell',
    'molecules/SemanticTable',
    'organisms/UnifiedTable',
  ].map(file =>
    readFileSync(
      join(process.cwd(), 'components/organisms/table', file + '.tsx'),
      'utf8'
    )
  ),
].join('\n');

describe('table System B style exports', () => {
  it('maps every legacy mode to the same compact geometry', () => {
    expect(TABLE_CANONICAL_ROW_MODE).toBe('compact');
    expect(resolveTableRowHeightPx()).toBe(40);
    expect(TABLE_ROW_MODES.dense).toBe(TABLE_ROW_MODES.compact);
    expect(TABLE_ROW_MODES.compact).toEqual({
      rowHeight: 40,
      contentHeight: 32,
    });
    expect(TABLE_ROW_MODES.list).toBe(TABLE_ROW_MODES.compact);
    expect(resolveTableRowHeightPx('list')).toBe(40);
    expect(tableRowModeStyle('list')).toEqual({
      '--table-row-height': '40px',
      '--table-cell-content-height': '32px',
    });
  });
  it('routes table row states, sticky headers, and fixed sizing through named System B classes', () => {
    expect(alignment.rowHeight).toBe('system-b-table-row-height');
    expect(rowState.selected).toBe('system-b-table-row-selected');
    expect(rowState.focusVisible).toBe('system-b-table-row-focus-visible');
    expect(contextualAction.cell).toBe('system-b-table-contextual-action-cell');
    expect(contextualAction.slot).toBe('system-b-table-contextual-action');
    expect(rowState.focused).toBe('system-b-table-row-focused');
    expect(selection.checked).toBe('system-b-table-selection-checked');
    expect(columnWidths.small).toBe('system-b-table-column-small');
    expect(columnWidths.actions).toBe('system-b-table-column-actions');
    expect(presets.stickyHeader).toContain('system-b-table-sticky-header');
    expect(presets.tableRow).toContain('system-b-table-row-shell');
    expect(presets.tableHeaderRow).toBe('h-8');
    expect(presets.tableHeaderCell).toContain(alignment.headerPadding);
    expect(presets.tableHeaderCell).not.toContain('line-clamp-1');
    expect(tableAlignment.text.right).toBe('text-right');
    expect(tableAlignment.headerButton.right).toContain('justify-end');
  });

  it('keeps shared table primitives free of local visual literals', () => {
    const source = sharedTableSource;
    expect(source).not.toMatch(/\b(?:bg|shadow|ring|border|w|min-w|h)-\[/);
    expect(source).not.toContain('leading-[');
    expect(source).not.toContain('h-12');
    expect(source).not.toMatch(/color-mix\(|rgba?\(|#[0-9a-fA-F]{3,8}\b/);
    expect(source).not.toMatch(/group-(?:hover|focus-visible)\/task-row:bg-/);
  });

  it('keeps reduced motion and the canonical row property in the stylesheet', () => {
    const designSystemSource = readFileSync(
      join(process.cwd(), 'styles/system-b-app.css'),
      'utf8'
    );

    expect(designSystemSource).toContain('height: var(--table-row-height);');
    expect(designSystemSource).toContain(
      `height: var(--table-row-height, ${resolveTableRowHeightPx()}px);`
    );
    expect(designSystemSource).toContain('--phone-list-row-height: 48px;');
    expect(designSystemSource).toContain(
      '@media (prefers-reduced-motion: reduce)'
    );
  });

  it('reserves contextual action geometry while exposing it for row intent states', () => {
    const designSystemSource = readFileSync(
      join(process.cwd(), 'styles/system-b-app.css'),
      'utf8'
    );

    expect(designSystemSource).toContain(
      '.system-b-table-contextual-action-cell'
    );
    expect(designSystemSource).toContain('pointer-events: none;');
    expect(designSystemSource).toContain('opacity: 0;');
    expect(designSystemSource).toContain(
      ':where(.system-b-table-contextual-action)[data-menu-open="true"]'
    );
  });
});

describe('shared table grid lines', () => {
  it('keeps row and sticky header surfaces free of horizontal rules', () => {
    const css = readFileSync(
      join(process.cwd(), 'styles/system-b-app.css'),
      'utf8'
    );
    const blocks =
      css.match(
        /[^{}]*\.system-b-table-(?:row-shell|row-base|sticky-header|sticky-group-header)\b[^{}]*\{[^}]*\}/g
      ) ?? [];
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      expect(block).not.toMatch(
        /(?:border(?:-top|-bottom|-block(?:-end|-start)?)?(?:-width|-style)?|box-shadow)\s*:/
      );
    }
  });

  it('keeps dividers off shared cell and row classes, including loading rows', () => {
    expect(
      sharedTableSource.match(
        /\b(?:divide-y|border-[bt])\b(?!-0)|shadow-\[inset_0_-?1px/g
      ) ?? []
    ).toEqual([]);
  });
});

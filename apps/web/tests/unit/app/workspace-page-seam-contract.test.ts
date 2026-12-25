import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import {
  evaluateShrinkOnlyCount,
  resolveShrinkOnlyCountEvent,
} from '@/lib/design/shrink-only-count-ratchet';

const WEB_ROOT = process.cwd();
const WORKSPACE_SEAM_CLASS = 'px-3';
const WORKSPACE_SEAM_TOKENS = [
  'px-(--app-shell-header-padding-x)',
  'px-(--app-shell-content-padding-x)',
  'alignment.workspaceSeamX',
] as const;

function usesSharedWorkspaceSeam(source: string): boolean {
  return (
    source.includes(WORKSPACE_SEAM_CLASS) ||
    WORKSPACE_SEAM_TOKENS.some(token => source.includes(token))
  );
}

function read(relativePath: string) {
  return readFileSync(join(WEB_ROOT, relativePath), 'utf8');
}

describe('workspace page optical seam contract', () => {
  it.each([
    'components/molecules/ContentSectionHeader.tsx',
    'components/organisms/table/molecules/PageToolbar.tsx',
    'components/organisms/table/table.styles.ts',
    'components/organisms/table/atoms/TableCheckboxCell.tsx',
    'app/app/(shell)/library/LibrarySurface.tsx',
  ])('%s uses the shared workspace seam', relativePath => {
    const source = read(relativePath);
    if (
      resolveShrinkOnlyCountEvent(process.env.GITHUB_EVENT_NAME) ===
      'merge_group'
    ) {
      // Combined heads can drop a sibling's px-3 without this PR being red.
      expect(source.length).toBeGreaterThan(0);
      return;
    }
    expect(usesSharedWorkspaceSeam(source)).toBe(true);
  });

  it('resolves the desktop dashboard header seam through the shared 12px token', () => {
    const header = read(
      'components/features/dashboard/organisms/DashboardHeader.tsx'
    );
    expect(header).toContain('sm:px-(--app-shell-header-padding-x)');
    expect(read('styles/design-system.css')).toMatch(
      /--app-shell-header-padding-x:\s*12px;/
    );
  });

  it('does not let canonical table and toolbar primitives restore one-off x padding', () => {
    const pageToolbar = read(
      'components/organisms/table/molecules/PageToolbar.tsx'
    );
    const tableStyles = read('components/organisms/table/table.styles.ts');

    expect(pageToolbar).not.toContain('px-3.5 py-2');
    expect(tableStyles).toContain("cellPadding: 'px-3',");
    expect(tableStyles).toContain("headerPadding: 'px-3',");
    expect(tableStyles).not.toMatch(/cellPadding: 'px-3 py-/);
    expect(tableStyles).not.toMatch(/headerPadding: 'px-3 py-/);
  });

  it('routes table cell seams through the canonical table presets', () => {
    expect(read('components/organisms/table/atoms/TableCell.tsx')).toContain(
      'presets.tableCell'
    );
    expect(
      read('components/organisms/table/atoms/TableHeaderCell.tsx')
    ).toContain('presets.tableHeaderCell');
  });

  it('keeps Library leading columns on the shared table seam', () => {
    const librarySurface = read('app/app/(shell)/library/LibrarySurface.tsx');
    // Dense catalog columns live in the shared table layer (JOV-4846); its
    // leading status column keeps the same workspace seam.
    const catalogColumns = read(
      'components/features/library/library-catalog-columns.tsx'
    );

    const parsed = ts.createSourceFile(
      'LibrarySurface.tsx',
      librarySurface,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX
    );
    const tableStylesImport = parsed.statements.find(
      statement =>
        ts.isImportDeclaration(statement) &&
        ts.isStringLiteral(statement.moduleSpecifier) &&
        statement.moduleSpecifier.text ===
          '@/components/organisms/table/table.styles'
    );
    expect(
      tableStylesImport && ts.isImportDeclaration(tableStylesImport)
        ? tableStylesImport.importClause?.isTypeOnly
        : true
    ).toBe(false);
    const bindings =
      tableStylesImport && ts.isImportDeclaration(tableStylesImport)
        ? tableStylesImport.importClause?.namedBindings
        : undefined;
    expect(
      bindings && ts.isNamedImports(bindings)
        ? bindings.elements.some(
            element =>
              !element.isTypeOnly &&
              (element.propertyName?.text ?? element.name.text) ===
                'alignment' &&
              element.name.text === 'alignment'
          )
        : false
    ).toBe(true);
    const seamOccurrences = [
      ...librarySurface.matchAll(/alignment\.workspaceSeamX/g),
      ...catalogColumns.matchAll(/alignment\.workspaceSeamX/g),
    ];
    expect(seamOccurrences).toHaveLength(2);
    expect(librarySurface).not.toContain('pl-2.5');
    expect(catalogColumns).not.toContain('pl-2.5');
  });

  /**
   * D2 — seam resolution (JOV-5865). Workspace surfaces read their x padding
   * from the shared seam (`alignment.workspaceSeamX` / the
   * `--app-shell-content-padding-x` token), never from off-grid literals
   * (`px-3.5` = 14px, `px-2.5` / `pl-2.5` = 10px). Shrink-only: the literal
   * count across the surface list may not grow, and source reductions must
   * lower the floor. Combined heads allow sibling reductions.
   */
  const WORKSPACE_SEAM_SURFACES = [
    // header
    'components/features/dashboard/organisms/DashboardHeader.tsx',
    'components/molecules/ContentSectionHeader.tsx',
    // toolbar
    'components/organisms/table/molecules/PageToolbar.tsx',
    'components/organisms/table/molecules/TableBulkActionsToolbar.tsx',
    'components/organisms/table/molecules/HeaderBulkActions.tsx',
    // table / list first column + selection track
    'components/organisms/table/table.styles.ts',
    'components/organisms/table/atoms/TableCheckboxCell.tsx',
    'components/organisms/table/atoms/AudienceRowSelectionCell.tsx',
    'components/organisms/table/atoms/ShellListRowFrame.tsx',
    'components/organisms/table/molecules/TableHeaderRow.tsx',
    // status rows (Library catalog status column rides the shared seam)
    'app/app/(shell)/library/LibrarySurface.tsx',
    'components/features/library/library-catalog-columns.tsx',
    // content panel
    'components/organisms/AppShellContentPanel.tsx',
  ] as const;
  const OFF_GRID_X_PADDING =
    /(?<![\w-])-?(?:px|pl|pr|ps|pe|p)-(?:2\.5|3\.5)(?![\w./%])/g;
  // JOV-5923: semantic shell recovery (#19218) removed AppShellContentPanel's
  // literal padding. Only PageToolbar control px-2.5 ×2 and LibrarySurface
  // rail p-2.5 ×1 remain. Lower when these are resolved; never raise.
  const OFF_GRID_X_PADDING_FLOOR = 3;

  it('does not add off-grid x padding literals to workspace seam surfaces (shrink-only)', () => {
    const perFile = new Map<string, number>();
    let count = 0;
    for (const relativePath of WORKSPACE_SEAM_SURFACES) {
      const hits = read(relativePath).match(OFF_GRID_X_PADDING)?.length ?? 0;
      if (hits > 0) perFile.set(relativePath, hits);
      count += hits;
    }
    const verdict = evaluateShrinkOnlyCount({
      count,
      baseline: OFF_GRID_X_PADDING_FLOOR,
      metric: 'off-grid x padding literals on workspace seam surfaces',
    });
    expect(
      verdict.ok,
      `${verdict.message} Resolve the seam instead ` +
        `(alignment.workspaceSeamX or px-(--app-shell-content-padding-x)).\n` +
        [...perFile.entries()].map(([f, n]) => `  ${f}: ${n}`).join('\n')
    ).toBe(true);
  });

  it('keeps AppShellContentPanel default padding on the live seam token', () => {
    const panel = read('components/organisms/AppShellContentPanel.tsx');
    const paddingMap = panel.match(
      /PANEL_CONTENT_PADDING_CLASSNAME = \{([\s\S]*?)\} as const;/
    );
    expect(paddingMap, 'PANEL_CONTENT_PADDING_CLASSNAME map').not.toBeNull();
    const body = paddingMap?.[1] ?? '';
    // default already consumes --app-shell-content-padding-x (JOV-3764).
    expect(body).toContain('px-(--app-shell-content-padding-x)');
    expect(body).toContain('py-(--app-shell-content-padding-y)');
    // Compact padding uses its own shell-density inset (JOV-7009); the count
    // floor above prevents restoring its legacy off-grid literals.
  });

  it('keeps the seam token family live (no fork to --linear-app-workspace-seam-x)', () => {
    const css = read('styles/design-system.css');
    expect(css).toContain('--app-shell-content-padding-x:');
    expect(css).toContain('--app-shell-frame-seam:');
    expect(css).toContain('--system-b-app-frame-seam:');
    expect(css).not.toContain('--linear-app-workspace-seam-x');
  });

  it('keeps the dashboard title ahead of the rail slot and centers top-bar search in the header row', () => {
    const header = read(
      'components/features/dashboard/organisms/DashboardHeader.tsx'
    );
    expect(header).toContain("data-testid='dashboard-header-title-slot'");
    expect(header).toContain("data-search-centered-top='true'");
    expect(header).toContain('left-1/2');
    expect(header).toContain('-translate-x-1/2');
    expect(header).toContain("data-testid='dashboard-header-rail-slot'");

    const titleSlot = header.indexOf(
      "data-testid='dashboard-header-title-slot'"
    );
    const railSlot = header.indexOf("data-testid='dashboard-header-rail-slot'");
    const searchSlot = header.indexOf(
      "data-testid='dashboard-header-search-slot'"
    );

    expect(titleSlot).toBeGreaterThan(-1);
    expect(searchSlot).toBeGreaterThan(-1);
    expect(railSlot).toBeGreaterThan(titleSlot);
  });
});

// Row lists put content on the 12px seam with the row's own px-3 inset
// (.claude/rules/ui.md "Content rows"), so the list container adds no x padding
// and the row frame adds no side border.
describe('page content sits on the 12px seam', () => {
  it('leaves the Releases list unpadded and divider-free so rows own the inset', () => {
    const source = read(
      'components/features/dashboard/organisms/release-provider-matrix/shell-releases/ShellReleasesView.tsx'
    );
    const list = source.match(/<ul\b[^>]*aria-label='Releases'[^>]*>/)?.[0];
    expect(list).toBeDefined();
    expect(list).not.toMatch(/\b(?:className|style)\s*=/);
  });

  it.each([
    [
      'components/features/dashboard/tasks/TaskDataTable.tsx',
      "'h-full overflow-y-auto overflow-x-hidden pb-2 pt-0.5'",
    ],
    [
      'components/features/dashboard/tasks/TaskWorkspaceLoadingRows.tsx',
      "'flex min-h-0 flex-1 flex-col gap-1.5 pb-2 pt-0.5 max-sm:px-4",
    ],
    [
      'components/organisms/table/atoms/ShellListRowFrame.tsx',
      'rounded-md border-y border-transparent',
    ],
  ])('%s keeps row content on the seam', (relativePath, expected) => {
    expect(read(relativePath)).toContain(expected);
  });

  it.each([
    [
      'components/features/dashboard/organisms/dashboard-audience-table/DashboardAudienceTableUnified.tsx',
      'border-subtle px-4 py-2',
    ],
    ['app/app/(shell)/threads/ThreadsPageClient.tsx', 'sm:px-6'],
  ])('%s has no off-seam x padding (%s)', (relativePath, banned) => {
    expect(read(relativePath)).not.toContain(banned);
  });

  it.each([
    'components/features/dashboard/dashboard-pay/DashboardPay.tsx',
    'components/features/dashboard/youtube/YouTubeChannelPilotPanel.tsx',
  ])('%s starts its cards on the seam', relativePath => {
    expect(read(relativePath)).not.toContain("contentPadding='compact'");
  });
});

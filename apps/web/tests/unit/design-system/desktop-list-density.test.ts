import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  TABLE_CANONICAL_ROW_MODE,
  TABLE_ROW_MODES,
} from '@/components/organisms/table/table.styles';

const WEB_ROOT = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..'
);

function source(relativePath: string): string {
  return readFileSync(join(WEB_ROOT, relativePath), 'utf8');
}

describe('desktop list density', () => {
  it('uses the same compact row for every mode', () => {
    expect(TABLE_CANONICAL_ROW_MODE).toBe('compact');
    expect(TABLE_ROW_MODES.compact).toEqual({
      rowHeight: 40,
      contentHeight: 32,
    });
    expect(TABLE_ROW_MODES.dense).toBe(TABLE_ROW_MODES.compact);
    expect(TABLE_ROW_MODES.list).toBe(TABLE_ROW_MODES.compact);
  });

  it('renders Work release rows on the canonical budget with one fixed art slot', () => {
    const row = source(
      'components/features/dashboard/organisms/release-provider-matrix/shell-releases/ShellReleaseRow.tsx'
    );

    expect(row).toContain('tableRowModeStyle()');
    expect(row).toContain('alignment.rowHeight');
    expect(row).toContain('SHELL_RELEASE_ART_SLOT_PX');
    expect(row).toContain('data-shell-release-art-slot');
    expect(row).not.toContain("density='spacious'");
    expect(row).not.toContain('size={40}');
  });

  it('drives the release matrix and its loading shell from the same row height', () => {
    const matrix = source(
      'components/features/dashboard/organisms/release-provider-matrix/ReleaseProviderMatrix.tsx'
    );
    const pending = source(
      'components/features/dashboard/organisms/ReleaseTablePendingShell.tsx'
    );
    const renderers = source(
      'components/features/dashboard/organisms/release-provider-matrix/utils/release-table-renderers.tsx'
    );

    expect(matrix).toContain("rowMode='compact'");
    expect(matrix).not.toMatch(/rowHeight=\{\d+\}/);
    expect(pending).toContain("rowMode='compact'");
    expect(pending).not.toMatch(/rowHeight=\{\d+\}/);
    expect(renderers).toContain('size={20}');
    expect(renderers).toContain("artistPlacement='inline'");
    expect(renderers).not.toContain('size={34}');
  });
});

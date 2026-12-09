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
  it('keeps the shared default dense row at 32px beside the explicit 44px people mode', () => {
    expect(TABLE_CANONICAL_ROW_MODE).toBe('dense');
    expect(Object.keys(TABLE_ROW_MODES)).toEqual(['dense', 'compact', 'list']);
    expect(TABLE_ROW_MODES.dense).toEqual({
      rowHeight: 32,
      contentHeight: 24,
    });
    expect(TABLE_ROW_MODES.list).toEqual({
      rowHeight: 44,
      contentHeight: 36,
    });
  });

  it('renders Work release rows at 44px with one fixed art slot', () => {
    const row = source(
      'components/features/dashboard/organisms/release-provider-matrix/shell-releases/ShellReleaseRow.tsx'
    );

    expect(row).toContain("tableRowModeStyle('list')");
    expect(row).toContain('alignment.rowHeight');
    expect(row).toContain('SHELL_RELEASE_ART_SLOT_PX');
    expect(row).toContain('data-shell-release-art-slot');
    expect(row).not.toContain("density='spacious'");
    expect(row).not.toContain('size={40}');
  });

  it('drives the release matrix and its loading shell from dense row mode', () => {
    const matrix = source(
      'components/features/dashboard/organisms/release-provider-matrix/ReleaseProviderMatrix.tsx'
    );
    const pending = source(
      'components/features/dashboard/organisms/ReleaseTablePendingShell.tsx'
    );
    const renderers = source(
      'components/features/dashboard/organisms/release-provider-matrix/utils/release-table-renderers.tsx'
    );

    expect(matrix).toContain("rowMode='dense'");
    expect(matrix).not.toMatch(/rowHeight=\{\d+\}/);
    expect(pending).toContain("rowMode='dense'");
    expect(pending).not.toMatch(/rowHeight=\{\d+\}/);
    expect(renderers).toContain('size={20}');
    expect(renderers).toContain("artistPlacement='inline'");
    expect(renderers).not.toContain('size={34}');
  });
});

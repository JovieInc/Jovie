import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const WEB_ROOT = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..'
);

function source(relativePath: string): string {
  return readFileSync(join(WEB_ROOT, relativePath), 'utf8');
}

/**
 * IA-P4-07 / PR-IA-5: mobile header height must not grow when routes register
 * shell header actions (Audience was 52px vs 48px elsewhere).
 */
describe('DashboardHeader shell height ratchet', () => {
  it('locks the header row to --app-shell-header-height at all breakpoints', () => {
    const header = source(
      'components/features/dashboard/organisms/DashboardHeader.tsx'
    );
    expect(header).toContain(
      "'h-(--app-shell-header-height) min-h-(--app-shell-header-height)'"
    );
    expect(header).not.toContain('MOBILE_HEADER_PADDING');
    expect(header).not.toMatch(/\bpb-2\b.*\bpt-3\b/);
    expect(header).not.toContain('max-sm:[&_button]:h-8');
  });

  it('keeps task workspace headers on the same token (no fork)', () => {
    const tasksBar = source(
      'components/features/dashboard/tasks/TasksPageWorkspaceToolbar.tsx'
    );
    expect(tasksBar).toContain('h-(--app-shell-header-height)');
    expect(tasksBar).toContain('min-h-(--app-shell-header-height)');
  });
});

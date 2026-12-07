import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('TasksPageClient single shell header (JOV-16949)', () => {
  const tasksPageClientSource = readFileSync(
    resolve(
      import.meta.dirname,
      '../../../components/features/dashboard/tasks/TasksPageClient.tsx'
    ),
    'utf8'
  );
  const toolbarSource = readFileSync(
    resolve(
      import.meta.dirname,
      '../../../components/features/dashboard/tasks/TasksPageWorkspaceToolbar.tsx'
    ),
    'utf8'
  );

  it('does not mount a second app-level header bar component', () => {
    expect(tasksPageClientSource).not.toContain('TaskWorkspaceHeaderBar');
    expect(tasksPageClientSource).not.toContain('<DashboardHeader');
  });

  it('composes the route toolbar from the canonical PageToolbar', () => {
    expect(toolbarSource).toContain('<PageToolbar');
    expect(tasksPageClientSource).toContain('TasksPageWorkspaceToolbar');
  });

  it('keeps the unified header-height token on the tasks toolbar (founder lock 2026-09-25)', () => {
    expect(toolbarSource).toContain(
      'h-(--app-shell-header-height) min-h-(--app-shell-header-height)'
    );
    expect(toolbarSource).not.toContain('--app-shell-header-height-compact');
  });
});

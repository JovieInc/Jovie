// Release-plan rules that emit no markup: which launch tasks a plan for
// released music keeps, when a release counts as out, and the SQL filter
// that hides untouched launch tasks of released music from task reads. Their unit tests
// own the behaviour; the release task panel stories own the pixels.
export const RELEASE_TASK_PLAN_FILES = [
  'apps/web/lib/release-tasks/launch-task-visibility.ts',
  'apps/web/lib/release-tasks/release-state.ts',
  'apps/web/lib/release-tasks/select-tasks.ts',
  'apps/web/lib/tasks/playbooks/music-release.ts',
];

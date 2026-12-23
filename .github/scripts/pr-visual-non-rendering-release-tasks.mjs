// Release-plan rules that emit no markup: which launch tasks a plan for
// released music keeps, and when a release counts as out. Their unit tests
// own the behaviour; the release task panel stories own the pixels.
export const RELEASE_TASK_PLAN_FILES = [
  'apps/web/lib/release-tasks/release-state.ts',
  'apps/web/lib/release-tasks/select-tasks.ts',
  'apps/web/lib/tasks/playbooks/music-release.ts',
];

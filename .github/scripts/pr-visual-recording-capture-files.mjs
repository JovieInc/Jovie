/** Recording visual captures: exact file owners for the task, Studio, light and takes captures. */
export const RECORDING_TASK_CAPTURE_FILES = new Set([
  'apps/web/components/features/dashboard/tasks/TaskRecordingAction.stories.tsx',
  'apps/web/components/features/dashboard/tasks/TaskRecordingAction.tsx',
  'apps/web/components/features/dashboard/tasks/task-editor-feedback.ts',
]);
export const RECORDING_HOST_CAPTURE_FILES = new Set([
  'apps/web/components/features/teleprompter-studio/StudioCameraBlocked.stories.tsx',
  'apps/web/components/features/teleprompter-studio/StudioCameraBlocked.tsx',
  'apps/web/components/features/teleprompter-studio/StudioDock.stories.tsx',
  'apps/web/components/features/teleprompter-studio/StudioDock.tsx',
  'apps/web/components/features/teleprompter-studio/TeleprompterStudio.stories.tsx',
  'apps/web/components/features/teleprompter-studio/TeleprompterStudio.tsx',
  'apps/web/components/features/teleprompter-studio/TeleprompterStudioHost.tsx',
  'apps/web/components/features/teleprompter-studio/use-studio-takes.ts',
  'apps/web/lib/tasks/recording-contract.ts',
  'apps/web/lib/teleprompter/ring-light.ts',
  'apps/web/lib/teleprompter/takes/contract.ts',
  'apps/web/lib/teleprompter/types.ts',
]);
// The Host capture leaves this panel closed, so the story is what shows it.
export const STUDIO_LIGHT_CAPTURE_FILES = new Set([
  'apps/web/components/features/teleprompter-studio/StudioLightPanel.stories.tsx',
  'apps/web/components/features/teleprompter-studio/StudioLightPanel.tsx',
]);
// The Host capture has no interview, so only the story shows a question.
export const STUDIO_QUESTION_CAPTURE_FILES = new Set([
  'apps/web/components/features/teleprompter-studio/StudioQuestion.stories.tsx',
  'apps/web/components/features/teleprompter-studio/StudioQuestion.tsx',
]);
export const RECORDING_TAKES_CAPTURE_FILES = new Set([
  'apps/web/app/(marketing)/renders/surfaces/task-recording-takes/page.tsx',
  'apps/web/components/features/teleprompter-studio/StudioTakesSheet.stories.tsx',
  'apps/web/components/features/teleprompter-studio/StudioTakesSheet.tsx',
  'apps/web/lib/screen-cert/RecordingTakesRenderFixture.tsx',
  'apps/web/lib/teleprompter/takes/client.ts',
]);

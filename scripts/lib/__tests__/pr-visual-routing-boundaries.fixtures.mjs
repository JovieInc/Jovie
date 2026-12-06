// Exact failed inputs from PR26970, run45953109499 (JOV-15384).
export const CHAT_REGRESSION = [
  'apps/web/app/api/chat/confirm-edit/route.ts',
  'apps/web/components/features/dashboard/dashboard-nav/DashboardNav.test.tsx',
  'apps/web/components/features/dashboard/dashboard-nav/DashboardNav.tsx',
  'apps/web/lib/ai/tools/bio-text.test.ts',
  'apps/web/lib/ai/tools/bio-text.ts',
  'apps/web/lib/ai/tools/extract-bio-candidate.ts',
  'apps/web/lib/ai/tools/import-bio-from-url.ts',
  'apps/web/lib/chat/message-text.test.ts',
  'apps/web/lib/chat/message-text.ts',
  'apps/web/lib/chat/new-chat-intent.ts',
  'apps/web/lib/chat/request-validation.ts',
  'apps/web/lib/chat/system-prompt.ts',
  'apps/web/lib/chat/tool-ui-registry.test.ts',
  'apps/web/lib/chat/tool-ui-registry.ts',
  'apps/web/lib/chat/types.ts',
];

// Previously misclassified non-rendering inputs, including PR26973. These implement
// SQL/authorization/tool calls and data contracts, not rendered components.
export const NON_RENDERING_REGRESSION = [
  'apps/web/lib/ovie/cost-ledger/index.ts',
  'apps/web/lib/ovie/cost-ledger/invoice.test.ts',
  'apps/web/lib/ovie/cost-ledger/invoice.ts',
  'apps/ios/Jovie/Core/ChatRepository.swift',
  'apps/ios/Jovie/Core/VoiceCaptureContracts.swift',
  'apps/ios/JovieTests/ChatRepositoryTests.swift',
  'apps/web/app/api/onboarding/welcome-chat/route.ts', // JOV-16282
  'apps/web/lib/youtube-library/classify.ts', // PR27328
  'apps/web/app/app/(shell)/dashboard/tasks/task-actions.test.ts',
  'apps/web/app/app/(shell)/dashboard/tasks/task-actions.ts',
  'apps/web/lib/chat/tool-schemas.ts',
  'apps/web/lib/chat/tools/tasks.test.ts',
  'apps/web/lib/chat/tools/tasks.ts',
  'apps/web/lib/db/client/connection.ts',
  'apps/web/lib/db/client/schema-db.ts',
  'apps/web/lib/tasks/errors.ts',
  'apps/web/lib/tasks/mutation-validation.server.ts',
  'apps/web/lib/tasks/mutations.server.ts',
  'apps/web/lib/tasks/task-view.ts',
  'apps/web/lib/tasks/types.ts',
];

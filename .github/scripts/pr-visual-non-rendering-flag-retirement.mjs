// JOV-16765 launch-flag retirement: what a removed flag leaves behind paints
// nothing. The legacy /app/feature-flags page only redirected and is deleted;
// the marketing flag registry, the chrome dead-end list and the production
// route allowlist are data. The pages that read them are captured on their own.
// Split from pr-visual-non-rendering-files.mjs to stay under the size-500 guard.
export const FLAG_RETIREMENT_FILES = [
  'apps/web/app/app/(shell)/feature-flags/page.tsx',
  'apps/web/lib/content-records/site-chrome.ts',
  'apps/web/lib/flags/marketing-static.ts',
  'apps/web/lib/security/production-blocked-routes.ts',
];

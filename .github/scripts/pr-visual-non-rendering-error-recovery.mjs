// Route error recovery paths that emit no markup.
// Split from pr-visual-non-rendering-files.mjs to stay under the size-500 guard.
export const ROUTE_ERROR_RECOVERY_FILES = [
  // Sentry dispatch: tags the exception and forwards it; it draws nothing.
  'apps/web/lib/errors/capture.ts',
  // Stale-deployment classification: pure predicates over error messages and
  // server-action codes. deployment-skew.test.ts proves each pattern.
  'apps/web/lib/errors/deployment-skew.ts',
  // The hook swaps the toast copy and refresh action; FeedbackProvider draws it
  // and its state stories capture the pixels, the hook suite the routing.
  'apps/web/lib/hooks/useChunkErrorHandler.ts',
];

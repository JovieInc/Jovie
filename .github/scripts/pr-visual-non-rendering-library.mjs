// Library storage, versions and documents.
export const LIBRARY_FILES = [
  'apps/web/app/api/promo-downloads/[id]/verify-otp/route.ts',
  'apps/web/lib/blob-inspection.ts',
  // JOV-16787 maps selection positions and keeps quotes without rendering.
  'apps/web/lib/creator-documents/comment-anchor.ts',
  // Work Files panel attach-elsewhere helpers: pure functions moved out of
  // LibraryFilesPanel.tsx, which renders their result and carries the capture.
  'apps/web/components/features/library/library-attach-elsewhere.ts',
  // Add Version rules and its browser upload (hash, length, blob, POST): the
  // LibraryAddVersion row renders their result and carries the Work capture.
  'apps/web/components/features/library/library-add-version-upload.ts',
  'apps/web/components/features/library/library-add-version.ts',
  // Work version stacks (JOV-9226): the Drizzle table definitions. Nothing
  // renders them until the Files tab reads versions in a later change.
  'apps/web/lib/db/schema/library-version-stacks.ts',
  // Its owned JSON API and the server store behind it: JSON in, JSON out;
  // the route and store suites prove them.
  'apps/web/app/api/library/versions/route.ts',
  'apps/web/lib/library/version-stacks-contract.ts',
  'apps/web/lib/library/version-stacks-store.server.ts',
  'apps/web/lib/library/version-stacks.server.ts',
  'apps/web/lib/library/version-stacks.ts',
];

// JOV-16556: authenticated JSON and JPEG endpoints, private persistence,
// and request validation. The photo and route-pipeline tests certify behavior.
export const MOBILE_PHOTO_BACKEND_FILES = [
  'apps/web/app/api/mobile/v1/photos/approved/route.ts',
  'apps/web/app/api/mobile/v1/photos/verdicts/route.ts',
  'apps/web/app/api/mobile/v1/photos/versions/[versionId]/route.ts',
  'apps/web/lib/api/route-pipeline.ts',
  'apps/web/lib/db/schema/library-content-graph.ts',
  'apps/web/lib/db/schema/library-photos.ts',
  'apps/web/lib/mobile/photos/contract.ts',
  'apps/web/lib/mobile/photos/media-link.ts',
  'apps/web/lib/mobile/photos/route.ts',
  'apps/web/lib/mobile/photos/store.ts',
  'apps/web/lib/mobile/photos/upload.ts',
];

// Creator segment inference, the tagged segment registry and the suggestions API emit no
// markup. They decide which existing items a surface selects; the chat surfaces that render
// them have their own captures. Functional checks: lib/creator/*.test.ts (JOV-9679).
export const CREATOR_SEGMENT_FILES = [
  'apps/web/app/api/suggestions/route.ts',
  'apps/web/lib/creator/segment-registry.ts',
  'apps/web/lib/creator/segments.ts',
];

// Marketing media checks, registries and generated assets.
export const MARKETING_MEDIA_FILES = [
  'apps/web/app/api/youtube-thumbnails/preview/route.ts',
  'apps/web/lib/services/album-art/storage.ts',
  'apps/web/lib/screenshots/registry.ts',
  // Scenario data and its types: read by the capture suite, they render nothing.
  'apps/web/lib/screenshots/dashboard-scenarios.ts',
  'apps/web/lib/screenshots/types.ts',
  // JOV-16900: image URL versioning returns a string and renders nothing; unit suites cover it.
  'apps/web/lib/images/versioning.ts',
  // JOV-16822: revision operations only manipulate typed board data.
  'apps/web/lib/artboards/homepage-hero.ts',
  // Marketing art upload lint: byte/pixel checks, a vision verdict, a JSON
  // route and a content-record kind. They render no markup; the pages that
  // show a published plate keep their own capture evidence.
  'apps/web/app/api/admin/marketing-media/route.ts',
  'apps/web/lib/content-records/marketing-media.ts',
  'apps/web/lib/content-records/registry.ts',
  'apps/web/lib/media/marketing-asset/banned-assets.json',
  'apps/web/lib/media/marketing-asset/banned.ts',
  'apps/web/lib/media/marketing-asset/deterministic.ts',
  'apps/web/lib/media/marketing-asset/index.ts',
  'apps/web/lib/media/marketing-asset/lint.ts',
  'apps/web/lib/media/marketing-asset/policy.ts',
  'apps/web/lib/media/marketing-asset/vision-judge.ts',
  // SEO certify debt baseline: read only by the seo-certify script and its
  // sweep test, which prove it; no route renders it.
  'apps/web/lib/seo/seo-certify-baseline.json',
];

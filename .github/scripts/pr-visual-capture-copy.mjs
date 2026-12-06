const PRODUCT_SHOTS = 'apps/web/lib/screenshots/product-shots';

/** @type {Array<[Set<string>, string]>} */
export const COPY_CAPTURE_ROUTES = [
  [new Set(['apps/web/components/features/pay/PayLanding.tsx']), '/pay'],
  [
    new Set(['apps/web/components/features/release/ReleaseCountdown.tsx']),
    '/product/pre-save',
  ],
  [new Set(['apps/web/lib/format-drop-date.ts']), '/app/dashboard/releases'],
  [new Set(['apps/web/lib/tasks/playbooks/youtube-video.ts']), '/app/tasks'],
  [
    // Shot specs and their re-rendered manifest render on /artist-profiles.
    new Set([`${PRODUCT_SHOTS}.ts`, `${PRODUCT_SHOTS}.manifest.json`]),
    '/artist-profiles',
  ],
];

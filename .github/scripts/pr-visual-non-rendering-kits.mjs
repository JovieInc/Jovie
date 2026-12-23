// Kit library (JOV-17677): JSON APIs and the server code behind them. JSON in,
// JSON out; the route, route-access and PGlite suites prove them. The kit
// artboard view's own files carry its capture.
export const KIT_LIBRARY_FILES = [
  'apps/web/app/api/kits/artboard/route.ts',
  'apps/web/app/api/kits/elements/purpose/route.ts',
  'apps/web/app/api/kits/elements/route.ts',
  'apps/web/app/api/kits/make-canon/route.ts',
  'apps/web/app/api/kits/route.ts',
  'apps/web/lib/kits/kit-elements.server.ts',
  'apps/web/lib/kits/kit-route-access.ts',
  // No page reads these until the kit artboard view, which removes them from
  // this list and carries their capture.
  'apps/web/lib/kits/kit-artboard.server.ts',
  'apps/web/lib/kits/kit-flag.ts',
  'apps/web/lib/kits/kit-library.server.ts',
];

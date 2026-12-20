/** Vercel build-source producers; the closure test reads them from disk. */

const CLOSURE_TEST = 'apps/web/scripts/vercel-build-source-closure.test.mjs';

/**
 * The closure test checks that .vercelignore keeps every web build and
 * postbuild entry and its local static imports. It reads those files from
 * disk, so Vitest's module graph never links it to them, and a PR that added
 * a stripped postbuild helper passed PR CI and failed only in the merge group
 * (#29407, JOV-17307). A new helper is always imported by an entry listed
 * here, so these sources cover it. The planner snapshot loads only .mjs and
 * .json, so this list is static; its contract test fails when it drifts from
 * the build scripts .vercelignore keeps.
 */
export const VERCEL_BUILD_SOURCE_INPUTS = Object.freeze([
  '.vercelignore',
  'apps/web/package.json',
  'apps/web/scripts/assert-public-lfs-files.mjs',
  'apps/web/scripts/ensure-sharp-runtime-traces.mjs',
  'apps/web/scripts/fix-standalone-loopback-hostname.mjs',
  'apps/web/scripts/resolve-package-json.mjs',
  'apps/web/scripts/stage-chat-ffmpeg.mjs',
  'apps/web/scripts/stage-runtime-data.mjs',
  'apps/web/scripts/standalone-alias-hydration.mjs',
  'apps/web/scripts/sync-standalone-assets.mjs',
  'apps/web/scripts/write-build-deployed-at.cjs',
  'apps/web/scripts/write-profile-mode-prerender-set.mjs',
]);

/** @type {Array<[string, string[]]>} */
export const VERCEL_BUILD_SOURCE_TEST_PRODUCERS =
  VERCEL_BUILD_SOURCE_INPUTS.map(source => [source, [CLOSURE_TEST]]);

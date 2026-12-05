'use strict';

const fixture = require('../lib/synthetic/crawl-content-fixture.json');
const PROFILE_HANDLE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

const PUBLIC_HTML_SURFACES = Object.freeze([
  { label: 'Homepage', path: '/', minimumBytes: 1_000 },
  { label: 'Public profile', path: '/tim', minimumBytes: 500 },
  { label: 'Signup', path: '/signup', minimumBytes: 500 },
  { label: 'Signin', path: '/signin', minimumBytes: 500 },
  { label: 'Start', path: '/start', minimumBytes: 500 },
  { label: 'Pricing', path: '/pricing', minimumBytes: 500 },
]);

function publicHtmlSurfaces(handle = 'tim') {
  if (!PROFILE_HANDLE.test(handle)) {
    throw new Error('Public profile handle is malformed.');
  }
  return PUBLIC_HTML_SURFACES.map(surface =>
    surface.label === 'Public profile'
      ? { ...surface, path: `/${handle}` }
      : surface
  );
}

// The staging canary opts in only after the protected-origin bootstrap has
// verified the exact Preview build. Production callers retain /tim. Both the
// synthetic profile and its known released work remain mandatory; an empty
// profile or a different release cannot turn the gate green.
function publicSurfaceOptionsFromEnvironment(env, buildInfo) {
  if (env.VERCEL_VERIFY_STAGING_FIXTURE !== 'true') {
    return {
      linkedReleaseHandle: env.VERCEL_VERIFY_LINKED_RELEASES || undefined,
    };
  }
  if (buildInfo.environment !== 'preview') {
    throw new Error(
      'Staging fixture canary requires a verified Preview build.'
    );
  }
  if (
    env.VERCEL_VERIFY_LINKED_RELEASES &&
    env.VERCEL_VERIFY_LINKED_RELEASES !== fixture.handle
  ) {
    throw new Error('Staging fixture canary cannot change the release owner.');
  }
  return {
    publicProfileHandle: fixture.handle,
    linkedReleaseHandle: fixture.handle,
    requiredReleasePath: `/${fixture.handle}/${fixture.release.slug}`,
  };
}

function assertRequiredReleasePath(paths, requiredPath) {
  if (requiredPath !== undefined && !paths.includes(requiredPath)) {
    throw new Error(
      'Release catalog does not link to the required fixture release.'
    );
  }
}

module.exports = {
  PUBLIC_HTML_SURFACES,
  publicHtmlSurfaces,
  publicSurfaceOptionsFromEnvironment,
  assertRequiredReleasePath,
};

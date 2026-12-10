// Path-alias imports are forbidden here: the golden-path-walk contract harness
// loads this module with plain Node, which has no bundler alias map.
export const PRIVATE_LAUNCH_FIXTURE_HANDLE = 'jovie-synthetic-launch';

export const PRIVATE_LAUNCH_FIXTURE = Object.freeze({
  email: 'launch-cert+synthetic-launch@jov.ie',
  handle: PRIVATE_LAUNCH_FIXTURE_HANDLE,
  profileId: 'fe2cf132-d042-4fc5-acef-36ccb3a4e939',
});

function isPublicProfilePublished(value: unknown): boolean {
  return value === true || value === 1 || value === 't';
}

export function isPrivateLaunchFixtureHandle(
  handle: string | null | undefined
): boolean {
  return handle?.toLowerCase() === PRIVATE_LAUNCH_FIXTURE_HANDLE;
}

export function isPrivateLaunchFixture(
  profile: {
    id: string;
    usernameNormalized: string;
  },
  synthetic: boolean
): boolean {
  return (
    profile.id === PRIVATE_LAUNCH_FIXTURE.profileId &&
    profile.usernameNormalized === PRIVATE_LAUNCH_FIXTURE.handle &&
    synthetic
  );
}

/**
 * A row is publicly readable only when the handle is not the reserved launch
 * fixture, the row exists, it is not the fixture row, and storage says published.
 */
export function isReadablePublicProfile(
  handle: string | null | undefined,
  row: { id: string; isPublic: unknown } | null | undefined
): boolean {
  return (
    !isPrivateLaunchFixtureHandle(handle) &&
    !!row &&
    row.id !== PRIVATE_LAUNCH_FIXTURE.profileId &&
    isPublicProfilePublished(row.isPublic)
  );
}

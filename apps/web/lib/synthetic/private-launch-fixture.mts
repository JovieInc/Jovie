export const PRIVATE_LAUNCH_FIXTURE = Object.freeze({
  email: 'launch-cert+synthetic-launch@jov.ie',
  handle: 'jovie-synthetic-launch',
  profileId: 'fe2cf132-d042-4fc5-acef-36ccb3a4e939',
});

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

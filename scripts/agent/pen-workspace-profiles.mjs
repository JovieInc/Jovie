// Shared profile rules for pen-workspace-locks.json (Tim 2026-12-05: one
// canonical Pen file). Exactly one profile is active; superseded profiles
// keep their paths as read-only evidence and can never be written through.
export function activeProfiles(manifest) {
  return Object.entries(manifest?.profiles ?? {})
    .filter(([, profile]) => (profile.status ?? 'active') === 'active')
    .map(([name]) => name);
}

export function isSuperseded(profile) {
  return profile?.status === 'superseded';
}

export function assertWritableProfile(profileName, profile) {
  if (isSuperseded(profile)) {
    throw new Error(
      `Pen workspace profile ${profileName} is superseded by ${profile.superseded_by}; its file is read-only evidence.`
    );
  }
}

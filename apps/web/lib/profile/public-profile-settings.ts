import type { Artist, CreatorProfile } from '@/types/db';
import { convertCreatorProfileToArtist } from '@/types/db';

/**
 * `creator_profiles.settings` is an open JSON bag that also holds operator,
 * review and commerce records. Everything a visitor can read goes through this
 * allowlist, so a new settings key stays private until someone adds it here.
 */
const PUBLIC_SETTINGS_KEYS = [
  'allowArtworkDownloads',
  'allowProfilePhotoDownloads',
  'heroRoleLabel',
  'hide_branding',
  'hometown',
  'searchable',
  'showOldReleases',
] as const;

export function toPublicProfileSettings(
  settings: unknown
): Record<string, unknown> {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
    return {};
  }
  const source = settings as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const key of PUBLIC_SETTINGS_KEYS) {
    const value = source[key];
    // Scalars only: a nested object could carry private fields along.
    if (['string', 'number', 'boolean'].includes(typeof value)) {
      result[key] = value;
    }
  }
  const notifications = source.notifications as
    | { artistEmailReady?: unknown }
    | null
    | undefined;
  if (typeof notifications?.artistEmailReady === 'boolean') {
    result.notifications = { artistEmailReady: notifications.artistEmailReady };
  }
  return result;
}

/**
 * The only conversion public profile pages may use: the returned artist is
 * serialized to the browser. Dashboard code keeps the raw converter because it
 * writes the owner's full settings back.
 */
export function toPublicArtist(profile: CreatorProfile): Artist {
  return convertCreatorProfileToArtist({
    ...profile,
    settings: toPublicProfileSettings(profile.settings),
  });
}

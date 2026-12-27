import { formatReleaseArtistLine } from '@/lib/discography/formatting';
import type { ProfilePrimaryActionCardRelease } from './ProfilePrimaryActionCard';

function getReleaseArtistNames(
  release: ProfilePrimaryActionCardRelease | null | undefined
) {
  const artistNames = release?.metadata?.artistNames;

  if (!Array.isArray(artistNames)) {
    return [];
  }

  return artistNames.filter(
    (name): name is string => typeof name === 'string' && name.trim().length > 0
  );
}

export function getReleaseCollaboratorLine(
  release: ProfilePrimaryActionCardRelease,
  artistName: string
) {
  const collaborators = getReleaseArtistNames(release).filter(
    name => name.toLowerCase() !== artistName.toLowerCase()
  );

  if (collaborators.length === 0) {
    return null;
  }

  return `w/ ${formatReleaseArtistLine(collaborators) ?? ''}`;
}

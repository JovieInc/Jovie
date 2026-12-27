import type { PublicMerchCard } from '@/lib/merch/types';
import type { Artist } from '@/types/db';

export interface PacArt {
  readonly url: string | null;
  readonly alt: string;
  readonly isReleaseArtwork: boolean;
  /** The art zone fell back to the artist's photo. */
  readonly isPersonArt: boolean;
  /** Radius when the art is not release artwork. */
  readonly fallbackRadiusClassName: string;
}

/**
 * Art zone of the profile PAC card. The merch state shows the merch image;
 * every other state shows the release artwork, with the artist's photo as
 * the fallback. People are circular, artwork square (Tim, 2026-12-23,
 * JOV-17937): a fallback to the artist's photo is a circle.
 */
export function resolvePacArt({
  stateKind,
  release,
  merchCard,
  artist,
}: {
  readonly stateKind: string;
  readonly release: {
    readonly title: string;
    readonly artworkUrl: string | null;
  } | null;
  readonly merchCard: Pick<PublicMerchCard, 'primaryImageUrl' | 'title'> | null;
  readonly artist: Pick<Artist, 'image_url' | 'name'>;
}): PacArt {
  const isMerch = stateKind === 'merch';
  const url = isMerch
    ? (merchCard?.primaryImageUrl ??
      release?.artworkUrl ??
      artist.image_url ??
      null)
    : (release?.artworkUrl ?? artist.image_url ?? null);
  const alt = isMerch
    ? (merchCard?.title ?? 'Merch')
    : release
      ? `${release.title} artwork`
      : artist.name;
  const isReleaseArtwork = !isMerch && Boolean(release?.artworkUrl);
  const isPersonArt =
    !isReleaseArtwork && Boolean(artist.image_url) && url === artist.image_url;
  return {
    url,
    alt,
    isReleaseArtwork,
    isPersonArt,
    fallbackRadiusClassName: isPersonArt
      ? 'rounded-full'
      : 'rounded-(--profile-action-radius)',
  };
}

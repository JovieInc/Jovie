import type { Artist } from '@/types/db';

/**
 * The bio a page shows until the artist writes one (JOV-9307).
 *
 * One sentence built in code from the songs already on the page, so it can only
 * repeat what the page shows. It is never stored: an artist's own bio always
 * wins, and the sentence keeps up with new songs by itself.
 *
 * Deliberately left out, from checks against 28 real artists:
 * - genre and hometown: public sources were wrong or disputed too often;
 * - years on older records: stores re-date reissues;
 * - "first", "latest", counts and praise: a catalogue can be incomplete.
 */
/** Set only while no bio was ever saved; a saved bio always wins. */
export type ArtistWithSongBio = Artist & { readonly song_bio?: string };

export interface SongBioRelease {
  readonly title: string;
  readonly releaseType?: string | null;
  readonly releaseDate?: string | Date | null;
  readonly artistNames?: readonly string[] | null;
}

interface SongBioItem {
  readonly title: string;
  readonly time: number;
  readonly isSingle: boolean;
  readonly guest: string | null;
}

/** Versions and side products that don't stand for the artist's work. */
const NOT_THE_WORK =
  /\b(re-?mix(?:es|ed)?|instrumentals?|live|mix|soundtrack|edit|version|sessions?|acoustic|sped up|slowed|radio|cover|karaoke|christmas|xmas|holidays?|anniversary)\b/i;
const RELEASE_TYPES = new Set(['album', 'ep', 'single']);
const BRACKETS = /\s*[([]([^)\]]*)[)\]]/g;
const DROPPED_BRACKET = /^(?:feat\.?|ft\.?|with|from)\s/i;
const REISSUE =
  /\b(?:deluxe|bonus|expanded|edition|re-?master(?:ed)?|explicit|clean)\b/i;
const DASH_SUFFIX =
  /\s+[-–—]\s+(?:EP|Single|[^-–—]*\b(?:edition|re-?master(?:ed)?)\b[^-–—]*)$/i;
const MAX_TITLE_LENGTH = 60;

function comparable(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function cleanTitle(title: string): string {
  return title
    .replaceAll(BRACKETS, (whole, inner: string) =>
      DROPPED_BRACKET.test(inner) || REISSUE.test(inner) ? '' : whole
    )
    .replace(DASH_SUFFIX, '')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

function toItem(
  release: SongBioRelease,
  artistKey: string,
  now: Date
): SongBioItem | null {
  if (!RELEASE_TYPES.has((release.releaseType ?? '').toLowerCase())) {
    return null;
  }
  const time = release.releaseDate
    ? new Date(release.releaseDate).getTime()
    : Number.NaN;
  if (Number.isNaN(time) || time > now.getTime()) return null;

  const credited = (release.artistNames ?? []).filter(Boolean);
  // Only releases this artist leads: not guest spots, not a mismatched import.
  if (credited.length > 0 && comparable(credited[0]) !== artistKey) return null;

  const title = cleanTitle(release.title);
  if (
    !title ||
    title.length > MAX_TITLE_LENGTH ||
    NOT_THE_WORK.test(release.title)
  ) {
    return null;
  }
  return {
    title,
    time,
    isSingle: release.releaseType?.toLowerCase() === 'single',
    // One name or none: a partial list would misstate the credit.
    guest: credited.length === 2 ? credited[1].trim() : null,
  };
}

function joinTitles(values: readonly string[]): string {
  if (values.length < 2) return values.join('');
  return `${values.slice(0, -1).join(', ')} and ${values.at(-1)}`;
}

/**
 * Returns the sentence, or null when fewer than two of the artist's own
 * releases are out: one song on its own reads thinner than nothing.
 */
export function buildSongBio(params: {
  readonly artistName: string;
  readonly releases: readonly SongBioRelease[];
  readonly now?: Date;
}): string | null {
  const artistName = params.artistName.trim();
  const artistKey = comparable(artistName);
  if (!artistKey) return null;
  const now = params.now ?? new Date();

  const seen = new Set<string>([artistKey]);
  const items = params.releases
    .map(release => toItem(release, artistKey, now))
    .filter((item): item is SongBioItem => item !== null)
    .sort((a, b) => b.time - a.time)
    .filter(item => {
      // A self-titled record would only repeat the name.
      const key = comparable(item.title);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

  const records = items.filter(item => !item.isSingle).slice(0, 2);
  const singles = items.filter(item => item.isSingle);
  const possessive = `${artistName}${/s$/i.test(artistName) ? '’' : '’s'}`;

  if (records.length === 0) {
    if (singles.length < 2) return null;
    const titles = singles.slice(0, 3).map(item => item.title);
    return `${possessive} singles include ${joinTitles(titles.reverse())}.`;
  }

  const titles = records.map(item => item.title).reverse();
  const newest = singles[0];
  const newestYear = newest ? new Date(newest.time).getUTCFullYear() : 0;
  if (newest && newestYear >= now.getUTCFullYear() - 1) {
    const guest = newest.guest ? ` with ${newest.guest}` : '';
    titles.push(`the ${newestYear} single ${newest.title}${guest}`);
  }
  if (titles.length < 2) return null;
  return `${possessive} records include ${joinTitles(titles)}.`.replace(
    /\.\.$/,
    '.'
  );
}

/**
 * Attach the sentence to a public artist, only while no bio was ever saved
 * (`null`). An emptied bio is saved as '' and means the artist wants none.
 * Unclaimed pages get none: no artist is there to correct a mismatched catalogue.
 */
export function withSongBio(
  artist: Artist,
  params: {
    readonly isClaimed: boolean;
    readonly savedBio: string | null | undefined;
    readonly releases: readonly SongBioRelease[];
    readonly now?: Date;
  }
): ArtistWithSongBio {
  if (!params.isClaimed || typeof params.savedBio === 'string') return artist;
  const songBio = buildSongBio({
    artistName: artist.name,
    releases: params.releases,
    now: params.now,
  });
  return songBio ? { ...artist, song_bio: songBio } : artist;
}

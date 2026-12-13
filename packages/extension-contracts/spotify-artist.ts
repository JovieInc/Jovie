const SPOTIFY_ORIGIN = 'https://open.spotify.com';
const ARTIST_PATH =
  /^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?artist\/([A-Za-z0-9]{22})\/?$/;

export function parseSpotifyArtistUrl(url: URL) {
  if (url.origin !== SPOTIFY_ORIGIN || url.username || url.password) {
    return null;
  }

  const artistId = ARTIST_PATH.exec(url.pathname)?.[1];
  return artistId
    ? { artistId, artistUrl: `${SPOTIFY_ORIGIN}/artist/${artistId}` }
    : null;
}

function cleanText(value: string) {
  return value
    .replaceAll(/\s+/g, ' ')
    .replaceAll(
      /[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g,
      ''
    )
    .trim();
}

function artistName(value: string) {
  return (
    cleanText(value)
      .slice(0, 80)
      .replace(/[\uD800-\uDBFF]$/, '')
      .trimEnd() || 'Spotify Artist'
  );
}

export function spotifyArtistNameFromTitle(title: string | null): string {
  const text = cleanText(title ?? '').replace(/(?:^|\s[|-]\s)Spotify$/i, '');
  return artistName(text);
}

export function buildSpotifyArtistStartPath(
  artistUrl: string,
  displayName: string
): string | null {
  try {
    const artist = parseSpotifyArtistUrl(new URL(artistUrl));
    if (artist?.artistUrl !== artistUrl) return null;

    const params = new URLSearchParams({
      starter_prompt: `Help me set up my artist profile using ${artistUrl}`,
      spotify_url: artistUrl,
      artist_name: artistName(displayName),
    });
    return `/start?${params}`;
  } catch {
    return null;
  }
}

export function isMusicBrainzId(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value
  );
}

/** Merged MBIDs are aliases only when the upstream canonical URL proves it. */
export function musicBrainzResponseId(
  response: Response | undefined,
  requestedId: string,
  kind: 'artist' | 'release' | 'recording'
): string | null {
  if (!response?.redirected) return requestedId;
  try {
    const url = new URL(response.url);
    const prefix = `/ws/2/${kind}/`;
    const id = url.pathname.startsWith(prefix)
      ? url.pathname.slice(prefix.length)
      : '';
    if (
      url.origin !== 'https://musicbrainz.org' ||
      url.username ||
      url.password ||
      !isMusicBrainzId(id)
    )
      return null;
    return id.toLowerCase();
  } catch {
    return null;
  }
}

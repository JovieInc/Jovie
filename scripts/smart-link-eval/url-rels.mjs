/** Which link a MusicBrainz url-rel points at, by host. */
export function classifyUrl(resource) {
  let host;
  try {
    host = new URL(resource).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (host.endsWith('spotify.com')) return 'spotify';
  if (host === 'youtu.be' || host.endsWith('youtube.com')) return 'youtube';
  if (host.endsWith('tidal.com')) return 'tidal';
  if (host.endsWith('deezer.com')) return 'deezer';
  if (host.endsWith('music.apple.com') || host.endsWith('itunes.apple.com')) {
    return 'apple_music';
  }
  return null;
}

/** Non-ended YouTube url-rels on one recording, in relation order. */
export function youtubeRelationUrls(relations) {
  const urls = [];
  for (const relation of relations ?? []) {
    const resource = relation?.url?.resource;
    if (!resource || relation.ended) continue;
    if (classifyUrl(resource) !== 'youtube') continue;
    if (!urls.includes(resource)) urls.push(resource);
  }
  return urls;
}

/**
 * Records other YouTube url-rels on the same recording as alternates.
 * The primary stays the first url-rel the builder already chose.
 */
export function withYoutubeAlternates(expectation, urls, date) {
  if (expectation?.status !== 'present') return expectation;
  const extras = [];
  for (const url of urls ?? []) {
    if (url && url !== expectation.url && !extras.includes(url)) {
      extras.push(url);
    }
  }
  if (!extras.length) return expectation;
  return {
    ...expectation,
    alternates: extras,
    alternatesSource: `live: musicbrainz url-rel, same recording (${date})`,
  };
}

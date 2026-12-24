/**
 * Contract replay: provider-shaped responses derived from the corpus's own
 * expected answers (JOV-16519).
 *
 * When no live recording exists for a request, the offline run answers from
 * here, so the score measures the engine's parsing, fan-out and identity
 * logic against internally consistent provider data. It is not evidence of
 * real catalog coverage; a live run (`run.mjs --live --record`) replaces these
 * answers with recorded ones, which take precedence in recordings.json.
 *
 * Modeled provider behavior, all from the engine's own source adapters:
 * - Deezer: /track/{id} and /track/isrc:{isrc} return a track object, or the
 *   DataException 800 error Deezer uses for "no data". A track that is not
 *   playable in the US is returned with readable: false.
 * - MusicBrainz: one /isrc/{isrc}?inc=url-rels read returns the recording and
 *   the expected YouTube and Tidal url-rels. The older artist-credits read and
 *   the second /recording/{id}?inc=url-rels hop stay answered so a recorded
 *   two-request trace still replays.
 * - Apple (iTunes lookup): an id lookup returns the song row, which carries
 *   no ISRC field. An ISRC lookup returns no rows (undocumented endpoint;
 *   Apple expectations are skipped).
 * - Spotify: no response; the harness has no Web API credentials.
 */
import { createHash } from 'node:crypto';
import { replayKey } from './replay.mjs';

const NO_DATA = { error: { type: 'DataException', code: 800 } };

function contractMbid(caseId) {
  const hex = createHash('sha256')
    .update(`smart-link-eval:${caseId}`)
    .digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function idFromUrl(provider, rawUrl) {
  if (!rawUrl) return null;
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (provider === 'spotify') {
    return /\/track\/([A-Za-z0-9]{22})\/?$/.exec(url.pathname)?.[1] ?? null;
  }
  if (provider === 'youtube') {
    if (url.hostname === 'youtu.be') {
      return /^\/([A-Za-z0-9_-]{11})/.exec(url.pathname)?.[1] ?? null;
    }
    return url.searchParams.get('v');
  }
  if (provider === 'tidal') {
    return /\/track\/(\d+)\/?$/.exec(url.pathname)?.[1] ?? null;
  }
  if (provider === 'deezer') {
    return /\/track\/(\d+)\/?$/.exec(url.pathname)?.[1] ?? null;
  }
  if (provider === 'apple_music') {
    return (
      url.searchParams.get('i') ??
      /\/song\/(?:[^/]+\/)?(\d+)\/?$/.exec(url.pathname)?.[1] ??
      null
    );
  }
  return null;
}

function deezerTrack(id, identity, readable) {
  return {
    id: Number(id),
    type: 'track',
    readable,
    title: identity.title,
    isrc: identity.isrc,
    link: `https://www.deezer.com/track/${id}`,
    artist: { name: identity.artist },
  };
}

/** Responses keyed like replay.mjs replayKey, each tagged origin: contract. */
export function buildContractResponses(cases, territory = 'US') {
  const responses = {};
  const country = territory.toLowerCase();
  const put = (url, status, body) => {
    responses[replayKey(url)] = { status, body, origin: 'contract' };
  };
  for (const testCase of cases) {
    const identity = testCase.expected?.identity;
    if (testCase.negative === 'fake_isrc') {
      const isrc = testCase.input;
      put(`https://api.deezer.com/track/isrc:${isrc}`, 200, NO_DATA);
      put(
        `https://itunes.apple.com/lookup?isrc=${isrc}&country=${country}&entity=song`,
        200,
        { resultCount: 0, results: [] }
      );
      put(
        `https://musicbrainz.org/ws/2/isrc/${isrc}?inc=artist-credits releases&fmt=json`,
        404,
        { error: 'Not Found' }
      );
      put(`https://musicbrainz.org/ws/2/isrc/${isrc}?fmt=json`, 404, {
        error: 'Not Found',
      });
      put(
        `https://musicbrainz.org/ws/2/isrc/${isrc}?inc=url-rels&fmt=json`,
        404,
        { error: 'Not Found' }
      );
      continue;
    }
    if (testCase.negative === 'removed_track') {
      const id = idFromUrl('deezer', testCase.input);
      put(`https://api.deezer.com/track/${id}`, 200, NO_DATA);
      continue;
    }
    if (!identity) continue;
    const providers = testCase.expected.providers;
    const mbid = contractMbid(testCase.id);
    put(`https://musicbrainz.org/ws/2/isrc/${identity.isrc}?fmt=json`, 200, {
      recordings: [
        {
          id: mbid,
          title: identity.title,
          'artist-credit': [{ name: identity.artist }],
        },
      ],
    });
    put(
      `https://musicbrainz.org/ws/2/isrc/${identity.isrc}?inc=artist-credits releases&fmt=json`,
      200,
      {
        recordings: [
          {
            id: mbid,
            title: identity.title,
            'artist-credit': [{ name: identity.artist }],
          },
        ],
      }
    );
    const relations = [];
    if (providers.youtube?.status === 'present') {
      relations.push({
        type: 'free streaming',
        ended: false,
        url: { resource: providers.youtube.url },
      });
    }
    if (providers.tidal?.status === 'present') {
      relations.push({
        type: 'streaming',
        ended: false,
        url: { resource: providers.tidal.url },
      });
    }
    put(
      `https://musicbrainz.org/ws/2/recording/${mbid}?inc=url-rels&fmt=json`,
      200,
      { id: mbid, relations }
    );
    // The engine reads url-rels on the ISRC itself. A second recording hop
    // does not fit after a slow first call, so this is the answer it needs.
    put(
      `https://musicbrainz.org/ws/2/isrc/${identity.isrc}?inc=url-rels&fmt=json`,
      200,
      {
        recordings: [
          {
            id: mbid,
            title: identity.title,
            'artist-credit': [{ name: identity.artist }],
            relations,
          },
        ],
      }
    );
    const deezer = providers.deezer;
    const deezerId =
      deezer?.status === 'present'
        ? idFromUrl('deezer', deezer.url)
        : testCase.bucket === 'deezer'
          ? idFromUrl('deezer', testCase.input)
          : null;
    // Editions share an ISRC, so the ISRC lookup may return another edition.
    const editionId = deezer?.alternates?.[0]
      ? idFromUrl('deezer', deezer.alternates[0])
      : deezerId;
    // A US-unplayable edition still exists in Deezer's catalog.
    const isrcBody = editionId
      ? deezerTrack(editionId, identity, deezer?.status === 'present')
      : testCase.category === 'region_limited'
        ? deezerTrack(
            `99940${testCase.id.replace(/\D/g, '').padStart(4, '0')}`,
            identity,
            false
          )
        : NO_DATA;
    put(`https://api.deezer.com/track/isrc:${identity.isrc}`, 200, isrcBody);
    if (testCase.bucket === 'deezer' && deezerId) {
      put(
        `https://api.deezer.com/track/${deezerId}`,
        200,
        deezerTrack(deezerId, identity, true)
      );
    }
    put(
      `https://itunes.apple.com/lookup?isrc=${identity.isrc}&country=${country}&entity=song`,
      200,
      { resultCount: 0, results: [] }
    );
    if (testCase.bucket === 'apple_music' && /^https:/.test(testCase.input)) {
      const trackId = idFromUrl('apple_music', testCase.input);
      const albumId = /\/album\/(\d+)/.exec(
        new URL(testCase.input).pathname
      )?.[1];
      put(
        `https://itunes.apple.com/lookup?id=${trackId}&entity=song&country=${country}`,
        200,
        {
          resultCount: 1,
          results: [
            {
              wrapperType: 'track',
              kind: 'song',
              trackId: Number(trackId),
              collectionId: Number(albumId),
              trackName: identity.title,
              artistName: identity.artist,
              trackViewUrl: `https://music.apple.com/${country}/album/${albumId}?i=${trackId}`,
            },
          ],
        }
      );
    }
  }
  return responses;
}

/**
 * MusicBrainz ISRC url-rel contract (JOV-18063). The one-request corpus read
 * carries the YouTube url-rel, and minimizing that recording keeps it.
 * Hermetic: corpus fixtures only, no network.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildContractResponses } from './contract.mjs';
import { minimizeResponse, replayKey } from './replay.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const corpus = JSON.parse(
  fs.readFileSync(path.join(HERE, 'fixtures/tracks.json'), 'utf8')
);

describe('MusicBrainz ISRC url-rels', () => {
  it('derives the YouTube url-rel from the one-request ISRC read', () => {
    const responses = buildContractResponses(corpus.cases, corpus.territory);
    const isrcKey = replayKey(
      'https://musicbrainz.org/ws/2/isrc/GBAHS1600463?inc=url-rels&fmt=json'
    );
    const recording = responses[isrcKey]?.body?.recordings?.[0];
    assert.equal(
      recording?.relations?.some(
        relation =>
          relation.url?.resource ===
          'https://music.youtube.com/watch?v=xTvyyoF_LZY'
      ),
      true,
      'the one-request ISRC read must carry the YouTube url-rel'
    );
  });

  it('keeps url-rels when an ISRC recording is minimized', () => {
    const minimized =
      /** @type {{ recordings: Array<{ relations: Array<{ url: { resource: string } }>; length?: number }> }} */ (
        minimizeResponse(
          'https://musicbrainz.org/ws/2/isrc/GBAHS1600463?inc=url-rels&fmt=json',
          {
            recordings: [
              {
                id: '8d5ac86a-bca6-4e10-a915-f6807628a05e',
                title: 'Song',
                length: 180000,
                relations: [
                  {
                    type: 'free streaming',
                    ended: false,
                    url: {
                      resource: 'https://music.youtube.com/watch?v=J6yWZUv9QJA',
                    },
                  },
                ],
              },
            ],
          }
        )
      );
    assert.equal(
      minimized.recordings[0].relations[0].url.resource,
      'https://music.youtube.com/watch?v=J6yWZUv9QJA'
    );
    assert.equal(minimized.recordings[0].length, undefined);
  });
});

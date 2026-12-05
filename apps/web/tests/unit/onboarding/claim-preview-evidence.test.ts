import { describe, expect, it } from 'vitest';
import { readClaimPreviewEvidence } from '../../e2e/utils/claim-preview-evidence';

const spotifyId = 'fixture-artist';

function chatStream(output: unknown): string {
  const chunk = { type: 'tool-output-available', toolCallId: 'artist', output };
  return `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`;
}

describe('claim preview evidence', () => {
  it('counts source-backed releases for the matching fixture', async () => {
    const response = chatStream({
      action: 'spotify_artist_confirmed',
      artist: { id: spotifyId },
      catalog: {
        total: 10,
        releases: [
          {
            id: 'abc',
            title: 'Fixture release',
            spotifyUrl: 'https://open.spotify.com/album/abc',
          },
        ],
      },
    });

    await expect(readClaimPreviewEvidence(response, spotifyId)).resolves.toBe(
      'lookup=matched catalog_releases=1'
    );
  });

  it.each([
    [null, 'artist_unavailable'],
    [{ id: 'different-artist' }, 'artist_mismatch'],
  ])('reports %j without claiming a release count', async (artist, lookup) => {
    const response = chatStream({ action: 'spotify_artist_confirmed', artist });

    await expect(readClaimPreviewEvidence(response, spotifyId)).resolves.toBe(
      `lookup=${lookup} catalog_releases=unknown`
    );
  });

  it('records zero when Spotify returned an empty catalog', async () => {
    const response = chatStream({
      action: 'spotify_artist_confirmed',
      artist: { id: spotifyId },
      catalog: { total: 0, releases: [] },
    });

    await expect(readClaimPreviewEvidence(response, spotifyId)).resolves.toBe(
      'lookup=matched catalog_releases=0'
    );
  });

  it('reports when no confirmation was streamed', async () => {
    const response = chatStream({ action: 'open_artist_picker' });

    await expect(readClaimPreviewEvidence(response, spotifyId)).resolves.toBe(
      'lookup=no_confirmation catalog_releases=unknown'
    );
  });
});

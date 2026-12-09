import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { expect, test } from '@playwright/test';
import { LIVE_ARTIST, liveContractClients } from './helpers/live-contract';

test('daily provider contracts: one dualipa lookup and read-only Spotify search', async () => {
  const receiptPath =
    process.env.LIVE_CONTRACT_RECEIPT ??
    'test-results/live-contract-receipt.json';
  const calls = { spotify: 0, musicfetch: 0 };
  let verdict = 'failure';
  try {
    const clients = liveContractClients({
      spotifyId: process.env.SPOTIFY_CLIENT_ID ?? '',
      spotifySecret: process.env.SPOTIFY_CLIENT_SECRET ?? '',
      musicfetchToken: process.env.MUSICFETCH_API_TOKEN ?? '',
    });
    try {
      const spotify = await clients.spotifySearch();
      expect(spotify.status).toBe(200);
      const result = spotify.json<{
        artists: { items: { id: string; name: string }[] };
      }>();
      expect(result.artists.items).toHaveLength(1);
      expect(result.artists.items[0]).toMatchObject({
        id: LIVE_ARTIST,
        name: 'Dua Lipa',
      });
      const musicfetch = await clients.musicfetchLookup();
      expect(musicfetch.status).toBe(200);
      const data = musicfetch.json<{
        result: {
          type: string;
          name: string;
          services: Record<string, { link?: string; url?: string }>;
        };
      }>();
      expect(data.result).toMatchObject({ type: 'artist', name: 'Dua Lipa' });
      for (const provider of ['spotify', 'appleMusic', 'deezer'])
        expect(
          data.result.services[provider]?.link ??
            data.result.services[provider]?.url
        ).toMatch(/^https:\/\//);
      expect(clients.calls).toEqual({ spotify: 2, musicfetch: 1 });
      verdict = 'success';
    } finally {
      Object.assign(calls, clients.calls);
    }
  } finally {
    mkdirSync(dirname(receiptPath), { recursive: true });
    writeFileSync(
      receiptPath,
      `${JSON.stringify(
        {
          schema: 'jovie.live-contract-receipt/v1',
          sha: process.env.GITHUB_SHA ?? 'local',
          providers: ['spotify', 'musicfetch'],
          handle: 'dualipa',
          calls,
          verdict,
        },
        null,
        2
      )}\n`
    );
  }
});

import type { UIMessage } from 'ai';
import { FEATURED_ARTIST_TIM_WHITE } from '@/data/featuredArtists';
import { SCRIPT_LINES } from '@/lib/chat/onboarding-script/script';
import { TIM_WHITE_PROFILE } from '@/lib/tim-white';

const release = FEATURED_ARTIST_TIM_WHITE.artist.releases.find(item =>
  item.src.endsWith('/take-me-over-remix.webp')
);
const confirmation = SCRIPT_LINES.find(
  line => line.key === 'confirm_artist_no_data:v5'
);
if (!release || !confirmation)
  throw new Error('Confirmed-profile fixture source is missing');

export const ONBOARDING_RESTORED_ARTWORK_URL =
  'https://onboarding-fixture.public.blob.vercel-storage.com/take-me-over-remix.webp';

/** Fixture confirmation history with checked-in artwork; no Spotify lookup. */
export const ONBOARDING_CONFIRMED_PROFILE_MESSAGES: UIMessage[] = [
  {
    id: 'fixture-selected-artist',
    role: 'user',
    parts: [{ type: 'text', text: TIM_WHITE_PROFILE.name }],
  },
  {
    id: 'fixture-confirmed-artist',
    role: 'assistant',
    parts: [
      { type: 'text', text: confirmation.text },
      {
        type: 'dynamic-tool',
        toolName: 'confirmSpotifyArtist',
        toolCallId: 'fixture-artist-confirmation',
        state: 'output-available',
        input: { spotifyArtistId: TIM_WHITE_PROFILE.spotifyArtistId },
        output: {
          action: 'spotify_artist_confirmed',
          spotifyArtistId: TIM_WHITE_PROFILE.spotifyArtistId,
          artist: {
            id: TIM_WHITE_PROFILE.spotifyArtistId,
            name: TIM_WHITE_PROFILE.name,
            url: TIM_WHITE_PROFILE.spotifyUrl,
            imageUrl: TIM_WHITE_PROFILE.avatarSrc,
          },
          catalog: {
            total: 1,
            releases: [
              {
                id: 'fixtureTakeMeOver',
                title: release.title,
                releaseType: 'single',
                releaseDate: release.year,
                artworkUrl: ONBOARDING_RESTORED_ARTWORK_URL,
                spotifyUrl: 'https://open.spotify.com/album/fixtureTakeMeOver',
              },
            ],
          },
        },
      },
      {
        type: 'dynamic-tool',
        toolName: 'checkHandle',
        toolCallId: 'fixture-handle-check',
        state: 'output-available',
        input: { handle: TIM_WHITE_PROFILE.handle },
        output: {
          action: 'check_handle',
          handle: TIM_WHITE_PROFILE.handle,
          summary: `Checking @${TIM_WHITE_PROFILE.handle}.`,
        },
      },
    ],
  },
];

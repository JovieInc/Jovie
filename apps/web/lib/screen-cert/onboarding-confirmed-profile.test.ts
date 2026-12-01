import { describe, expect, it } from 'vitest';
import { deriveProfileBuilderState } from '@/components/features/onboarding/onboardingChatHelpers';
import { FEATURED_ARTIST_TIM_WHITE } from '@/data/featuredArtists';
import { TIM_WHITE_PROFILE } from '@/lib/tim-white';
import {
  ONBOARDING_CONFIRMED_PROFILE_MESSAGES,
  ONBOARDING_RESTORED_ARTWORK_URL,
} from './onboarding-confirmed-profile';

describe('confirmed-profile render history', () => {
  it('restores the actual artist, handle and catalog through confirmed tool outputs', () => {
    const state = deriveProfileBuilderState({
      messages: ONBOARDING_CONFIRMED_PROFILE_MESSAGES,
      handleDraft: null,
      selectedArtist: null,
    });
    expect(state.artistConfirmed).toBe(true);
    expect(state.handle).toBe(TIM_WHITE_PROFILE.handle);
    expect(state.artist).toMatchObject({
      id: TIM_WHITE_PROFILE.spotifyArtistId,
      name: TIM_WHITE_PROFILE.name,
      url: TIM_WHITE_PROFILE.spotifyUrl,
      imageUrl: TIM_WHITE_PROFILE.avatarSrc,
    });
    const release = FEATURED_ARTIST_TIM_WHITE.artist.releases.find(item =>
      item.src.endsWith('/take-me-over-remix.webp')
    );
    expect(state.artist?.catalog).toEqual({
      total: 1,
      releases: [
        {
          id: 'fixtureTakeMeOver',
          title: release?.title,
          releaseType: 'single',
          releaseDate: release?.year,
          artworkUrl: ONBOARDING_RESTORED_ARTWORK_URL,
          spotifyUrl: 'https://open.spotify.com/album/fixtureTakeMeOver',
        },
      ],
    });
  });
});

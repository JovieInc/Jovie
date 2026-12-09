import { describe, expect, it } from 'vitest';
import {
  validateArtistSearchQuery,
  validateHandle,
  validatePlaylistInput,
  validateSpotifyArtistId,
} from '@/lib/validation/schemas/spotify';

describe('spotify validation helpers', () => {
  it('validates spotify artist ids', () => {
    expect(validateSpotifyArtistId('4Z8W4fKeB5YxbusRsdQVPb')).toEqual({
      success: true,
      data: '4Z8W4fKeB5YxbusRsdQVPb',
    });
    expect(validateSpotifyArtistId('short')).toMatchObject({
      success: false,
    });
  });

  it('validates search queries and handles', () => {
    expect(validateArtistSearchQuery('  radiohead  ')).toEqual({
      success: true,
      data: 'radiohead',
    });
    expect(validateHandle('my_handle')).toEqual({
      success: true,
      data: 'my_handle',
    });
    expect(validateHandle('bad name')).toMatchObject({ success: false });
  });

  it('normalizes playlist urls to ids', () => {
    expect(
      validatePlaylistInput({
        playlistInput:
          'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M',
      })
    ).toEqual({
      success: true,
      data: { playlistId: '37i9dQZF1DXcBWIGoYBM5M' },
    });
  });
});

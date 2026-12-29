/** An invented artist with one invented song, as Spotify returns them. */
export const artist = {
  id: 'FictionalSun0000000001',
  name: 'Fictional Sun',
  url: 'https://open.spotify.com/artist/FictionalSun0000000001',
  imageUrl: 'https://i.scdn.co/image/fictionalsun',
  genres: ['ambient'],
  followers: 600,
};
export const song = {
  id: 'TestMoon00000000000001',
  title: 'Invented Moon',
  releaseType: 'single',
  releaseDate: '2025-01-02',
  artworkUrl: 'https://i.scdn.co/image/inventedmoon',
  spotifyUrl: 'https://open.spotify.com/album/TestMoon00000000000001',
};
export const album = {
  id: song.id,
  name: song.title,
  release_date: song.releaseDate,
  release_date_precision: 'day',
  total_tracks: 1,
  album_type: 'single',
  external_urls: { spotify: song.spotifyUrl },
  artists: [artist],
  images: [{ url: song.artworkUrl }],
  tracks: {
    items: [
      {
        id: 'TestTrack0000000000001',
        name: song.title,
        disc_number: 1,
        track_number: 1,
        explicit: false,
        duration_ms: 120000,
        artists: [artist],
      },
    ],
  },
};

// Keep Spotify, auth and database writes out of the browser preview.
async function previewOnly(): Promise<never> {
  throw new Error('Playlist changes are unavailable in Storybook.');
}

export { previewOnly as setCurrentAdminAsPlaylistSpotifyPublisher };

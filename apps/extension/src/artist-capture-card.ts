import type { ExtensionDiscoverySuggestion } from '@jovie/extension-contracts';

export function createArtistCaptureCard(
  artist: ExtensionDiscoverySuggestion,
  action: HTMLButtonElement
) {
  const card = document.createElement('section');
  card.className = 'card stack-sm discovery-card';

  const platform = document.createElement('p');
  platform.className = 'eyebrow';
  platform.textContent = 'Spotify';

  const heading = document.createElement('h2');
  heading.className = 'section-title';
  heading.textContent = artist.artistName;

  const url = document.createElement('p');
  url.className = 'section-body discovery-url';
  url.textContent = artist.artistUrl;

  card.append(platform, heading, url, action);
  return card;
}

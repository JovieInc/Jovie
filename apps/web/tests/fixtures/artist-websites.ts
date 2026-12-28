export const artist = {
  id: 'page-2',
  owner_user_id: 'owner-2',
  handle: 'luneauxpins',
  name: 'Lune aux Pins',
  location: 'Montréal',
  spotify_id: '',
  is_verified: false,
  is_featured: false,
  published: true,
  marketing_opt_out: true,
  created_at: '2026-12-20T00:00:00Z',
};

export const websitePaste =
  'https://tickets.example/été\nhttps://scam9.example\nhttps://shop.example';

export const websiteNames = [
  [1, 'Billets'],
  [3, 'Boutique'],
] as const;

const siteIds = new Map([
  ['shop.example', 'w_abcdefghijklmnop'],
  ['tickets.example', 'w_qrstuvwxyz012345'],
]);

export function checkedSite(
  link: { normalizedUrl: string; suggestedTitle: string },
  base: string
) {
  const id = siteIds.get(new URL(link.normalizedUrl).hostname);
  if (!id) return null;
  return {
    id,
    artist_id: artist.id,
    platform: 'website',
    displayText: link.suggestedTitle,
    url: `${base}/out/${id}`,
    clicks: 0,
    created_at: artist.created_at,
  };
}

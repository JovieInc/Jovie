import type { ContentState } from './types';

export function contentFixture(state: ContentState | 'empty', seed = 17332) {
  const missing = state === 'missing-media';
  const count = state === 'empty' ? 0 : state === 'max' ? 500 : 1;
  const artist = missing
    ? 'Élan 🌙 ليلى'
    : 'Élan 🌙 ليلى and the Midnight Orchestra of the Coastal Shore';
  const track =
    'Après la pluie — ليلة في الميناء 🎹 (Extended Midnight Orchestra Recording) '.repeat(
      2
    ) + 'Live from the Coast with the North Ensemble';
  const media = missing ? null : '/apple-touch-icon.png';
  const url = `https://example.invalid/${'nightfall'.repeat(220)}`;
  return {
    state,
    artist,
    track,
    url,
    media,
    followers: state === 'max' ? 9_876_543_210 : 1_234_567,
    bio: 'Élan records the changing tides from a small studio on the northern shore. Each piece starts with a field recording: a gull above the harbor, rain against the glass, a ferry pulling away. The ensemble trades tapes across three time zones and meets every winter to play the arrangements live. Their latest collection pairs strings with the voices of the night crew, who recorded their parts on the walk home from the docks. Listen closely for the old lighthouse bell just before the final chorus on the last song.',
    releases: Array.from({ length: count }, (_, index) => ({
      id: `fixture-${seed}-${index}`,
      title: `${missing ? 'Nocturne' : track} · ${index + 1}`,
      artworkUrl: media,
      releaseDate: '2026-01-01',
      releaseType: 'single' as const,
      spotifyUrl: `${url}/${index}`,
    })),
  };
}

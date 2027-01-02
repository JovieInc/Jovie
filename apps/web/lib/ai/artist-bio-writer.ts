import { withoutSpotifyMetrics } from './spotify-metric-text';

interface ArtistBioWriterInput {
  readonly artistName: string;
  readonly existingBio: string | null;
  readonly genres: string[];
  readonly spotifyUrl: string | null;
  readonly appleMusicUrl: string | null;
  readonly profileViews: number | null;
  readonly releaseCount: number;
  readonly notableReleases: string[];
}

interface ArtistBioWriterOutput {
  readonly draft: string;
  readonly facts: string[];
  readonly voiceDirectives: string[];
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US').format(value);
}

export function buildArtistBioDraft(
  input: ArtistBioWriterInput
): ArtistBioWriterOutput {
  const bio = withoutSpotifyMetrics(input.existingBio)?.trim();
  const catalog = `${input.releaseCount} release${input.releaseCount === 1 ? '' : 's'}`;
  const views =
    input.profileViews !== null && input.profileViews > 0
      ? `${formatNumber(input.profileViews)} view${input.profileViews === 1 ? '' : 's'}`
      : null;
  const sentences: string[] = [];
  if (bio) {
    sentences.push(
      `${input.artistName} describes their work: "${bio.length > 180 ? `${bio.slice(0, 180)}…` : bio}"`
    );
  }
  if (views) {
    sentences.push(
      `${bio ? 'Their' : `${input.artistName}'s`} Jovie profile has received ${views}.`
    );
  }
  if (input.genres.length > 0) {
    sentences.push(
      `${sentences.length ? 'They make' : `${input.artistName} makes`} ${input.genres.slice(0, 3).join(', ')} music.`
    );
  }
  if (input.releaseCount > 0) {
    const titles = input.notableReleases.slice(0, 2).join(' and ');
    sentences.push(
      `${sentences.length ? 'Their' : `${input.artistName}'s`} catalog has ${catalog}${titles ? `, including ${titles}` : ''}.`
    );
  }
  const draft = sentences.join(' ') || input.artistName;
  const facts = [
    `Catalog size: ${catalog}`,
    ...(input.notableReleases.length && input.releaseCount > 0
      ? [`Releases: ${input.notableReleases.slice(0, 2).join(', ')}`]
      : []),
    ...(views ? [`Jovie profile: ${views}`] : []),
    `Spotify profile linked: ${input.spotifyUrl ? 'yes' : 'no'}`,
    `Apple Music profile linked: ${input.appleMusicUrl ? 'yes' : 'no'}`,
  ];

  const voiceDirectives = [
    'Write in third person with editorial credibility, not marketing hype.',
    'Anchor claims to verifiable data points and avoid fabricated achievements.',
    'Balance artistry and market signal in 2-3 tight paragraphs.',
    'Use vivid but precise language in the style of premium music journalism.',
  ];

  return { draft, facts, voiceDirectives };
}

export type { ArtistBioWriterInput, ArtistBioWriterOutput };

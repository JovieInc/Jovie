/**
 * The first thing Jovie says to a new customer: what it already has, in their
 * words, then one question. No zeros and no internal words.
 */

export interface WelcomeMessageParams {
  displayName: string;
  releaseCount: number;
  trackCount: number;
}

function foundLine(releaseCount: number, trackCount: number): string | null {
  if (trackCount > 0) {
    return trackCount === 1
      ? 'I found your track.'
      : `I found ${trackCount.toLocaleString('en-US')} of your tracks.`;
  }
  if (releaseCount > 0) {
    return releaseCount === 1
      ? 'I found your release.'
      : `I found ${releaseCount.toLocaleString('en-US')} of your releases.`;
  }
  return null;
}

export function buildWelcomeMessage({
  displayName,
  releaseCount,
  trackCount,
}: WelcomeMessageParams): string {
  // The whole name: a band or pen name cut to its first word greets nobody.
  const name = displayName.trim();
  return [
    name ? `Welcome to Jovie, ${name}.` : 'Welcome to Jovie.',
    foundLine(releaseCount, trackCount),
    'What are you putting out next?',
  ]
    .filter(Boolean)
    .join(' ');
}

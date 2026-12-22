/**
 * Homepage round 2 (JOV-16579 / JOV-17142): copy for the five one-picture sections
 * between hero and footer. Wiring into `/` is JOV-17143; this module is the
 * code-owned source until publication slots exist.
 *
 * Rules: H2 breaks on two lines max, body one line at 1440, say "launch" never
 * "drop", no prices or plan names (offer truth only on live routes).
 */
export const HOMEPAGE_ROUND2_COPY = {
  everyRelease: {
    id: 'every-release',
    headline: 'One link. Every service.',
    body: 'Each release gets its own page that opens wherever people listen.',
  },
  everyAsset: {
    id: 'every-asset',
    headline: 'Every asset, ready to launch.',
    body: 'Visualizers, covers and story packs, sorted by release.',
  },
  askJovie: {
    id: 'ask-jovie',
    headline: 'Ask once. It knows your catalog.',
    body: 'Pitch a track in one line. Jovie already has the artist and track.',
  },
  yourProfile: {
    id: 'your-profile',
    headline: 'One name. Found everywhere.',
    body: 'Your profile leads with what matters now.',
  },
  claim: {
    id: 'claim',
    headline: 'Claim your name.',
    handleLabel: 'Your handle',
    handlePlaceholder: 'yourname',
  },
} as const;

export const HOMEPAGE_ROUND2_HEADLINE_BREAKS: Readonly<
  Record<string, readonly [string, string]>
> = {
  [HOMEPAGE_ROUND2_COPY.everyRelease.headline]: ['One link.', 'Every service.'],
  [HOMEPAGE_ROUND2_COPY.everyAsset.headline]: [
    'Every asset,',
    'ready to launch.',
  ],
  [HOMEPAGE_ROUND2_COPY.askJovie.headline]: [
    'Ask once.',
    'It knows your catalog.',
  ],
  [HOMEPAGE_ROUND2_COPY.yourProfile.headline]: [
    'One name.',
    'Found everywhere.',
  ],
};

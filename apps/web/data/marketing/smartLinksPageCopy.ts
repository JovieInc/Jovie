import { FEATURE_DEMO_RELEASE } from '@/data/marketing/featureDemoRelease';

/** The live example smart link the page and the dial open. */
export const LIVE_EXAMPLE_HREF = '/tim/never-say-a-word?noredirect=1';

/** /smart-links marketing copy (copy-in-data; not raw JSX literals). */
export const SMART_LINKS_PAGE_COPY = {
  metadata: {
    title: 'Smart Links',
    description:
      'One release link that opens in the listener’s chosen app, with services sorted by country. Explore the haptic streaming dial and create a Smart Link on your Jovie profile.',
  },
  liveExampleLabel: 'Open the live example',
  demoArtistName: FEATURE_DEMO_RELEASE.artist,
} as const;

import { APP_ROUTES } from '@/constants/routes';

/**
 * Deterministic rows for the live DSP list on /product/dsp-links, on the
 * shared demo release. Saved URLs are each service's search for it, never a
 * real track id. Pandora's find URL is the shipped search template.
 */
export const DSP_LINKS_FIXTURE = {
  findQuery: 'slow weather',
  findUrl: 'https://www.pandora.com/search/slow%20weather/tracks',
  services: [
    {
      key: 'spotify',
      label: 'Spotify',
      href: 'https://open.spotify.com/search/slow%20weather',
    },
    {
      key: 'tidal',
      label: 'Tidal',
      href: 'https://tidal.com/search?q=slow%20weather',
    },
    {
      key: 'deezer',
      label: 'Deezer',
      href: 'https://www.deezer.com/search/slow%20weather',
    },
    {
      key: 'pandora',
      label: 'Pandora',
      href: null,
    },
  ],
} as const;

export const DSP_LINKS_COPY = {
  seo: {
    title: 'DSP links',
    description:
      'One outbound link per service. A saved URL opens that service. A service without a URL stays on Find until a URL is saved.',
  },
  headline: 'DSP links',
  support:
    'One outbound link per service. A saved URL opens that service. A service without a URL stays on Find until a URL is saved.',
  links: [
    { href: APP_ROUTES.PRODUCT, label: 'Product' },
    { href: APP_ROUTES.SMART_LINKS, label: 'Smart Links' },
    { href: APP_ROUTES.PRICING, label: 'Pricing' },
  ],
} as const;

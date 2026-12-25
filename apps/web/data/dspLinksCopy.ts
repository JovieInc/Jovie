import { APP_ROUTES } from '@/constants/routes';

/**
 * Every word on /product/dsp-links (JOV-17951). The stills are captures of
 * the real release rows, Apple suggestion, paste form, release page and
 * country stores for Ivo Lindqvist. The stills keep the service names.
 */
export const DSP_LINKS_COPY = {
  seo: {
    title: 'Streaming links',
    description:
      'Connect Spotify, and Jovie looks for your releases on Apple and Deezer.',
  },
  headline: 'Jovie finds your links.',
  support:
    'Connect Spotify, and Jovie looks for your releases on Apple and Deezer.',
  quietLink: { href: APP_ROUTES.SMART_LINKS, label: 'Smart links' },
  links: [
    { href: APP_ROUTES.PRODUCT, label: 'Product' },
    { href: APP_ROUTES.SMART_LINKS, label: 'Smart links' },
    { href: APP_ROUTES.PRICING, label: 'Pricing' },
  ],
  suggestion: {
    title: 'The right Ivo Lindqvist.',
    support: 'Two people can share a name. When Jovie is unsure, it asks.',
  },
  paste: {
    title: 'Still missing one? Paste it.',
    support: 'Pick the service, paste the address, and add it to your release.',
  },
  listeners: {
    title: 'Then listeners can pick it.',
    support: 'The link you added shows up on your release page.',
  },
  country: {
    title: 'Opens in their country.',
    support: 'An Apple link goes to the listener’s own store.',
  },
  closing: {
    title: 'See what Jovie finds.',
  },
  shots: {
    found: {
      src: '/img/marketing/dsp-links/found.webp',
      alt: 'Night Ferry and Slow Weather with the Spotify, Apple and Deezer links Jovie found.',
      width: 896,
      height: 832,
      mobileSrc: '/img/marketing/dsp-links/found-390.webp',
    },
    suggestion: {
      src: '/img/marketing/dsp-links/suggestion.webp',
      alt: 'Apple suggestion for Ivo Lindqvist, with Add and Not me.',
      width: 896,
      height: 196,
      mobileSrc: '/img/marketing/dsp-links/suggestion-390.webp',
    },
    paste: {
      src: '/img/marketing/dsp-links/paste.webp',
      alt: 'Night Ferry with the paste form open: Provider, URL, Cancel and Add.',
      width: 896,
      height: 770,
      mobileSrc: '/img/marketing/dsp-links/paste-390.webp',
    },
    listeners: {
      src: '/img/marketing/dsp-links/fans.webp',
      alt: 'Night Ferry with YouTube added, beside the release page where a listener picks a service.',
      width: 1664,
      height: 1358,
      mobileSrc: '/img/marketing/dsp-links/fans-390.webp',
    },
    country: {
      src: '/img/marketing/dsp-links/country.webp',
      alt: 'Night Ferry on Apple, opening in the Sweden, Germany and Japan stores.',
      width: 1664,
      height: 674,
      mobileSrc: '/img/marketing/dsp-links/country-390.webp',
    },
  },
} as const;

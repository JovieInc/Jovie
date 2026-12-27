import type { CampaignBrief } from '../types';

/** Test data only; nothing here is published. */
export const JOVIE_TEST_BRIEF: CampaignBrief = {
  id: 'jovie-release-day-test',
  brand: 'Jovie',
  who: 'Independent artists with a release coming out',
  moment: 'Release morning',
  lost: 'Fans landing on a dead link',
  opposite: 'Every fan finds the release wherever they listen',
  outcome: 'One link that opens the release on every service',
  headline: ['One link.', 'Every service.'],
  facts: ['smart-link-editing-and-customization', 'auto-sync-from-spotify'],
  slides: [
    {
      kind: 'record',
      photo: 0,
      time: '12:00 AM',
      lines: [
        { label: 'Release', value: 'Out now' },
        { label: 'Link', value: 'Broken' },
      ],
    },
    {
      kind: 'record',
      photo: 1,
      time: '12:01 AM',
      lines: [
        { label: 'Release', value: 'Out now' },
        { label: 'Link', value: 'Every service' },
      ],
    },
    { kind: 'message' },
    { kind: 'end' },
  ],
  page: {
    sections: [
      {
        id: 'smart-links',
        heading: 'Smart links',
        body: 'Jovie finds your release on each service and keeps one link for it.',
      },
    ],
  },
  button: { label: 'Claim your profile', hrefKind: 'signup' },
  rotation: [
    {
      id: 'release',
      label: 'Release',
      photos: [
        {
          id: 'jovie-release-1',
          src: '/test/release-1.jpg',
          alt: 'Album cover on a phone',
        },
        {
          id: 'jovie-release-2',
          src: '/test/release-2.jpg',
          alt: 'Release page on a phone',
        },
      ],
    },
  ],
};

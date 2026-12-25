import type { HomeCatalog } from './home-catalog';

/** Made-up artist for tests and stories: the repo is public. */
export const HOME_CATALOG_FIXTURE: HomeCatalog = {
  lead: {
    id: 'release-night-ferry',
    title: 'Night Ferry',
    releaseDate: '2026-10-30T00:00:00.000Z',
    smartLinkPath: '/paper-satellites/night-ferry',
    weeklyClicks: 412,
  },
  waiting: [
    {
      id: 'task-cover',
      title: 'Pick a cover for the live video',
      detail: 'Tomorrow',
    },
    {
      id: 'task-set-time',
      title: 'Confirm the Copenhagen set time',
      detail: 'Friday',
    },
  ],
  jovieDoing: [
    {
      id: 'task-tidal',
      title: 'Finding Night Ferry on Tidal',
      detail: 'Drafting',
    },
    { id: 'task-credits', title: 'Credits for Paper Satellites' },
  ],
  last30Days: [
    { id: 'profile-views', label: 'Profile Views', value: 1284 },
    { id: 'link-clicks', label: 'Link Clicks', value: 412 },
  ],
};

export const HOME_CATALOG_LEAD_ONLY_FIXTURE: HomeCatalog = {
  lead: {
    id: 'release-low-sun',
    title: 'Low Sun',
    releaseDate: '2019-03-14T00:00:00.000Z',
    smartLinkPath: '/paper-satellites/low-sun',
  },
  waiting: [],
  jovieDoing: [],
  last30Days: [],
};

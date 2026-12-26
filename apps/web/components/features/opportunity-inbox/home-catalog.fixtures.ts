import { HOME_ACTIVITY, type HomeCatalog } from './home-catalog';

/** Made-up artist for tests and stories: the repo is public. */
export const HOME_CATALOG_FIXTURE = {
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
      title: 'pick a cover for the live video',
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
      detail: 'Now',
    },
    {
      id: 'task-credits',
      title: 'Credits for Paper Satellites',
      detail: 'Next',
    },
  ],
  sinceYesterday: [
    { id: 'subscribers', label: HOME_ACTIVITY.subscribers, value: 1284 },
    { id: 'link-clicks', label: HOME_ACTIVITY.clicks, value: 412 },
  ],
} satisfies HomeCatalog;

export const HOME_CATALOG_LEAD_ONLY_FIXTURE = {
  lead: {
    id: 'release-low-sun',
    title: 'Low Sun',
    releaseDate: '2019-03-14T00:00:00.000Z',
    smartLinkPath: '/paper-satellites/low-sun',
  },
  waiting: [],
  jovieDoing: [],
  sinceYesterday: [],
} satisfies HomeCatalog;

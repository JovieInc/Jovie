import type { JovieWorkItem } from '@/lib/activity/jovie-work-feed';
import type { HomeReleaseLead } from '@/lib/home/home-release-types';
import type { DashboardAnalyticsResponse } from '@/types/analytics';
import type { HomeSetupProgress } from './OpportunityInboxEmptyState';

export const UNFINISHED_SETUP: HomeSetupProgress = {
  profileComplete: true,
  musicConnected: true,
  linksAdded: false,
};

export const UPCOMING_RELEASE_LEAD: HomeReleaseLead = {
  availability: 'available',
  release: {
    id: 'release-first-frost',
    title: 'First Frost',
    artworkUrl: null,
    releaseDate: '2027-01-16T00:00:00.000Z',
    upcoming: true,
    nextStepTitle: 'Approve the playlist pitch',
  },
};

export const LATEST_RELEASE_LEAD: HomeReleaseLead = {
  availability: 'available',
  release: {
    id: 'release-night-ferry',
    title: 'Night Ferry',
    artworkUrl: null,
    releaseDate: '2026-11-02T00:00:00.000Z',
    upcoming: false,
    nextStepTitle: null,
  },
};

export const LONG_TITLE_RELEASE_LEAD: HomeReleaseLead = {
  availability: 'available',
  release: {
    id: 'release-long',
    title:
      'A Very Long Release Title That Keeps Going Past The Edge Of Any Reasonable Column Width (Deluxe Edition)',
    artworkUrl: null,
    releaseDate: '2027-02-20T00:00:00.000Z',
    upcoming: true,
    nextStepTitle:
      'Confirm the credits, the lyrics, the explicit flag and the distributor territory list before the pitch window closes',
  },
};

export const NO_RELEASE_LEAD: HomeReleaseLead = {
  availability: 'available',
  release: null,
};

export const UNKNOWN_RELEASE_LEAD: HomeReleaseLead = {
  availability: 'unknown',
  release: null,
};

function workItem(
  id: string,
  title: string,
  phase: JovieWorkItem['phase'],
  statusLabel: string
): JovieWorkItem {
  return {
    id,
    source: 'workflow_run',
    phase,
    title,
    description: '',
    icon: 'workflow',
    timestamp: '2026-12-22T10:00:00.000Z',
    statusLabel,
  };
}

export const HOME_WORK_ITEMS: readonly JovieWorkItem[] = [
  workItem(
    'w1',
    'Pitching First Frost to playlists',
    'in_progress',
    'Ready for you'
  ),
  workItem('w2', 'Finding Night Ferry on Tidal', 'pending', 'Today'),
  workItem('w3', 'Clip for Slow Weather', 'pending', 'Tomorrow'),
  workItem('w4', 'Fourth item hidden by the limit', 'pending', 'Friday'),
  workItem('w5', 'Already done', 'completed', 'Done'),
];

export const HOME_WEEK_ANALYTICS: DashboardAnalyticsResponse = {
  profile_views: 1284,
  listen_clicks: 312,
  subscribers: 37,
  top_cities: [],
  top_countries: [],
  top_referrers: [],
};

export const HOME_ZERO_ANALYTICS: DashboardAnalyticsResponse = {
  profile_views: 0,
  listen_clicks: 0,
  subscribers: 0,
  top_cities: [],
  top_countries: [],
  top_referrers: [],
};

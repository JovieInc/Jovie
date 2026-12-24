/**
 * Centralized breadcrumb label map.
 * Uses sentence case (only first word capitalized) for consistency.
 *
 * Add new routes here to ensure consistent breadcrumb display.
 */
export const BREADCRUMB_LABELS: Record<string, string> = {
  // Dashboard routes
  dashboard: 'Dashboard',
  profile: 'Profile',
  profiles: 'Profile',
  presence: 'Profile',
  contacts: 'Contacts',
  library: 'Work',
  releases: 'Releases',
  audience: 'Audience',
  insights: 'Insights',
  earnings: 'Earnings',
  analytics: 'Analytics',
  chat: 'New Chat',
  chats: 'Chats',
  threads: 'Chats',
  'tour-dates': 'Tour dates',

  // Settings routes
  settings: 'Settings',
  appearance: 'Appearance',
  notifications: 'Notifications',
  billing: 'Billing',
  usage: 'Usage stats',

  // Admin routes
  admin: 'Admin',
  hud: 'Ops',
  people: 'People',
  growth: 'Growth',
  waitlist: 'Waitlist',
  creators: 'Creators',
  users: 'Users',
  activity: 'Activity',
  campaigns: 'Campaigns',
  ingest: 'Ingest',
  investors: 'Investors',
  screenshots: 'Screenshots',
  feedback: 'Feedback',
  'visibility-audit': 'Visibility Audit',

  // Dev-only hero capture (/dev/hero-shell) reads as the Work surface.
  'hero-shell': 'Work',

  // Root routes. `/app` is Home: the header bell is its shell entry when the
  // rail drops the Home row, so header, tab title and bell agree (T0.2).
  app: 'Home',
} as const;

/**
 * Get breadcrumb label for a route segment.
 * Falls back to sentence case conversion if not in map.
 */
export function getBreadcrumbLabel(segment: string): string {
  if (!segment) return '';
  if (segment in BREADCRUMB_LABELS) {
    return BREADCRUMB_LABELS[segment];
  }
  // Fallback: convert "some-route" to "Some route" (sentence case)
  return segment.replaceAll('-', ' ').replace(/^\w/, c => c.toUpperCase());
}

import type {
  AdminGrowthView,
  AdminPeopleView,
} from '@/constants/admin-navigation';
import { APP_ROUTES } from '@/constants/routes';

function legacyPeopleHref(view: AdminPeopleView): string {
  const params = new URLSearchParams({ view });
  return `${APP_ROUTES.ADMIN_PEOPLE}?${params.toString()}`;
}

function legacyGrowthHref(
  view: AdminGrowthView,
  searchParams?: URLSearchParams
): string {
  const params = new URLSearchParams(searchParams);
  params.set('view', view);
  if (view !== 'outreach') {
    params.delete('queue');
  }
  const query = params.toString();
  return query
    ? `${APP_ROUTES.ADMIN_GROWTH}?${query}`
    : APP_ROUTES.ADMIN_GROWTH;
}

export const ADMIN_LEGACY_REDIRECT_MAP = {
  [APP_ROUTES.ADMIN_WAITLIST]: {
    workspace: 'people',
    view: 'waitlist',
    href: legacyPeopleHref('waitlist'),
  },
  [APP_ROUTES.ADMIN_CREATORS]: {
    workspace: 'people',
    view: 'creators',
    href: legacyPeopleHref('creators'),
  },
  [APP_ROUTES.ADMIN_USERS]: {
    workspace: 'people',
    view: 'users',
    href: legacyPeopleHref('users'),
  },
  [APP_ROUTES.ADMIN_RELEASES]: {
    workspace: 'people',
    view: 'releases',
    href: legacyPeopleHref('releases'),
  },
  [APP_ROUTES.ADMIN_FEEDBACK]: {
    workspace: 'people',
    view: 'feedback',
    href: legacyPeopleHref('feedback'),
  },
  [APP_ROUTES.ADMIN_LEADS]: {
    workspace: 'growth',
    view: 'leads',
    href: legacyGrowthHref('leads'),
  },
  [APP_ROUTES.ADMIN_OUTREACH]: {
    workspace: 'growth',
    view: 'outreach',
    href: legacyGrowthHref('outreach'),
  },
  [APP_ROUTES.ADMIN_OUTREACH_EMAIL]: {
    workspace: 'growth',
    view: 'outreach',
    queue: 'email',
    href: legacyGrowthHref('outreach', new URLSearchParams({ queue: 'email' })),
  },
  [APP_ROUTES.ADMIN_OUTREACH_DM]: {
    workspace: 'growth',
    view: 'outreach',
    queue: 'dm',
    href: legacyGrowthHref('outreach', new URLSearchParams({ queue: 'dm' })),
  },
  [APP_ROUTES.ADMIN_OUTREACH_REVIEW]: {
    workspace: 'growth',
    view: 'outreach',
    queue: 'review',
    href: legacyGrowthHref(
      'outreach',
      new URLSearchParams({ queue: 'review' })
    ),
  },
  [APP_ROUTES.ADMIN_CAMPAIGNS]: {
    workspace: 'growth',
    view: 'campaigns',
    href: legacyGrowthHref('campaigns'),
  },
  [APP_ROUTES.ADMIN_INGEST]: {
    workspace: 'growth',
    view: 'ingest',
    href: legacyGrowthHref('ingest'),
  },
  [APP_ROUTES.ADMIN_GROWTH_YC_METRICS]: {
    workspace: 'ops',
    href: APP_ROUTES.ADMIN_NOW,
  },
  [APP_ROUTES.ADMIN_OPS]: {
    workspace: 'overview',
    href: APP_ROUTES.ADMIN_NOW,
  },
  [APP_ROUTES.ADMIN_CHAT]: {
    workspace: 'overview',
    href: APP_ROUTES.ADMIN_NOW,
  },
  [APP_ROUTES.ADMIN_OUTBOUND]: {
    workspace: 'growth',
    view: 'outreach',
    href: legacyGrowthHref('outreach'),
  },
  [APP_ROUTES.ADMIN_FEATURES]: {
    workspace: 'feature_registry',
    href: APP_ROUTES.ADMIN_FEATURE_REGISTRY,
  },
  [APP_ROUTES.HUD]: {
    workspace: 'overview',
    href: APP_ROUTES.ADMIN_NOW,
  },
  [APP_ROUTES.ADMIN_NEEDS_YOU]: {
    workspace: 'inbox',
    href: APP_ROUTES.ADMIN_INBOX,
  },
} as const;

import { sql as drizzleSql } from 'drizzle-orm';
import { INTERNAL_ACCOUNT_EMAIL_SQL_PATTERN } from '@/lib/utils/email';
import { FUNNEL_BOTTLENECK_MIN_SAMPLE } from './signup-funnel';

export function setupOutcomesQuery(since: string, until: string) {
  return drizzleSql`
    WITH starts AS (
      SELECT count(*) FILTER (WHERE properties->>'outcome' = 'reached')::int AS started,
        count(*) FILTER (WHERE properties->>'outcome' = 'dropped'
          AND properties->>'reason' IN ('not_listed', 'no_match'))::int AS scratch
      FROM server_analytics_events
      WHERE event_name = 'funnel_step'
        AND occurred_at >= ${since}::timestamptz AND occurred_at < ${until}::timestamptz
        AND properties->>'funnel_id' = 'artist_signup'
        AND properties->>'step' = 'onboarding_started'
        AND properties->>'cohort' IS DISTINCT FROM 'synthetic'
    ), claims AS (
      SELECT p.id, p.claimed_at, p.claimed_at + interval '7 days' AS deadline,
        p.spotify_id IS NULL AS scratch
      FROM creator_profiles p JOIN users u ON u.id = p.user_id
      WHERE p.claimed_at >= ${since}::timestamp AND p.claimed_at < ${until}::timestamp
        AND p.is_claimed AND p.is_public
        AND coalesce(trim(u.email),'') !~* ${INTERNAL_ACCOUNT_EMAIL_SQL_PATTERN}
    ), pages AS (
      SELECT count(*)::int AS pages,
        count(*) FILTER (WHERE EXISTS (
          SELECT 1 FROM daily_profile_views v WHERE v.creator_profile_id = c.id
            AND v.view_date BETWEEN c.claimed_at::date AND c.deadline::date
            AND v.updated_at > c.claimed_at
        ))::int AS opened,
        count(*) FILTER (WHERE scratch)::int AS saved,
        count(*) FILTER (WHERE scratch AND (
          EXISTS (SELECT 1 FROM tour_dates WHERE profile_id = c.id AND created_at BETWEEN c.claimed_at AND c.deadline)
          OR EXISTS (SELECT 1 FROM social_links WHERE creator_profile_id = c.id AND created_at BETWEEN c.claimed_at AND c.deadline)
          OR EXISTS (SELECT 1 FROM discog_releases WHERE creator_profile_id = c.id AND created_at BETWEEN c.claimed_at AND c.deadline)
          OR EXISTS (SELECT 1 FROM merch_cards WHERE creator_profile_id = c.id AND created_at BETWEEN c.claimed_at AND c.deadline)
        ))::int AS populated
      FROM claims c
    )
    SELECT * FROM starts CROSS JOIN pages
  `;
}

export interface SetupCounts {
  started: number;
  pages: number;
  opened: number;
  scratch: number;
  saved: number;
  populated: number;
}

export async function readSetupOutcomes(
  now: Date,
  read: (
    query: ReturnType<typeof setupOutcomesQuery>
  ) => Promise<SetupCounts | undefined>
) {
  const daysAgo = (days: number) =>
    new Date(now.getTime() - days * 86_400_000).toISOString();
  const since = daysAgo(14);
  const until = daysAgo(7);
  try {
    const counts = await read(setupOutcomesQuery(since, until));
    if (!counts) return undefined;
    const { started, pages, opened, scratch, saved, populated } = counts;
    return {
      since,
      until,
      everyone: {
        started,
        pages,
        opened,
        share:
          started >= FUNNEL_BOTTLENECK_MIN_SAMPLE ? opened / started : null,
      },
      withoutSpotify: {
        started: scratch,
        saved,
        populated,
        share:
          scratch >= FUNNEL_BOTTLENECK_MIN_SAMPLE ? populated / scratch : null,
      },
      caveat:
        'Anonymous starts and claimed pages are separate cohorts. Shares compare totals, not matched people. Opens use calendar days through day seven, not an exact 168-hour window. Only consented visits are stored, so opens can read low. An owner visiting while signed out counts as someone else.',
    };
  } catch {
    return undefined;
  }
}
